# DuckDB in AWS Lambda — Tennis Analytics

Minimal showcase demonstrating how to embed [DuckDB](https://duckdb.org/) inside an AWS Lambda function to perform ad-hoc SQL inserts and queries against [S3 Tables](https://docs.aws.amazon.com/AmazonS3/latest/userguide/s3-tables.html) (Apache Iceberg format).

## Scenario

A hypothetical tennis analytics platform where **S3 Tables** serve as the **silver layer** of a medallion architecture. Multiple bronze sources feed data at different cadences — live scoring APIs, post-match XML reports, player ranking feeds — but this repo focuses **only** on the DuckDB-in-Lambda piece: a single Rust Lambda that can insert and query data directly against an Iceberg table using DuckDB.

## Architecture

```
┌──────────────────────────────────────────────┐
│              AWS Lambda (Rust, ARM64)         │
│                                              │
│  ┌─────────────────────────────────────────┐ │
│  │ DuckDB (in-memory)                      │ │
│  │  ├── Extensions: httpfs, aws, avro,     │ │
│  │  │   iceberg (bundled, air-gapped)      │ │
│  │  ├── S3 credential chain (IAM role)     │ │
│  │  └── ATTACH ... TYPE iceberg            │ │
│  │       ENDPOINT_TYPE s3_tables           │ │
│  └─────────────────────────────────────────┘ │
│                      │                       │
└──────────────────────│───────────────────────┘
                       ▼
          ┌────────────────────────┐
          │  S3 Tables (Iceberg)   │
          │  └── match_stats       │
          └────────────────────────┘
```

## What Gets Deployed

- **S3 Tables bucket** with a namespace and one Iceberg table (`match_stats`)
- **Rust Lambda** (512 MB, ARM64) with DuckDB v1.4.4 and bundled extensions
- **IAM policy** granting the Lambda read/write access to S3 Tables

## DuckDB Bundling

The CDK stack handles the entire bundling process during `cdk deploy`:

1. **Before bundling** (cargo-lambda build): downloads the pre-built `libduckdb` shared library for Linux ARM64
2. **After bundling**: copies `libduckdb.so` into the Lambda package and downloads + extracts four DuckDB extensions (`aws`, `httpfs`, `iceberg`, `avro`) into `/var/task/duckdb_extensions/`

The Lambda runs in an air-gapped environment — auto-install and auto-load of extensions are disabled. Extensions are loaded manually in dependency order.

## Prerequisites

- [Rust toolchain](https://rustup.rs/) with `cargo-lambda` installed
- [Node.js](https://nodejs.org/) (v18+)
- [AWS CDK CLI](https://docs.aws.amazon.com/cdk/v2/guide/cli.html) (`npm install -g aws-cdk`)
- [Docker](https://www.docker.com/) (required by cargo-lambda-cdk for cross-compilation)
- AWS account with S3 Tables enabled (available in us-east-1, us-east-2, us-west-2)

## Deploy

```bash
cd cdk
npm install

# Create a .env file
cat > .env <<EOF
ENV_NAME=dev
AWS_ACCOUNT=123456789012
AWS_REGION=us-east-1
PROJECT_OWNER=YourName
EOF

npx cdk deploy
```

## Invoke

**Insert a test record:**
```bash
aws lambda invoke \
  --function-name tennislab-dev-duckdb \
  --payload '{
    "table_arn": "arn:aws:s3tables:us-east-1:ACCOUNT_ID:bucket/tennislab-dev-iceberg-bucket",
    "table_name": "match_stats",
    "namespace": "tennislab_dev_tennis",
    "action": "insert"
  }' \
  /dev/stdout
```

**Read records:**
```bash
aws lambda invoke \
  --function-name tennislab-dev-duckdb \
  --payload '{
    "table_arn": "arn:aws:s3tables:us-east-1:ACCOUNT_ID:bucket/tennislab-dev-iceberg-bucket",
    "table_name": "match_stats",
    "namespace": "tennislab_dev_tennis",
    "action": "read"
  }' \
  /dev/stdout
```

## Cleanup

```bash
cd cdk
npx cdk destroy
```

## Table Schema

| Column | Type | Required |
|--------|------|----------|
| match_id | string | yes |
| tournament | string | yes |
| surface | string | yes |
| player_name | string | yes |
| opponent_name | string | yes |
| sets_won | int | yes |
| sets_lost | int | yes |
| aces | int | yes |
| double_faults | int | yes |
| first_serve_pct | double | no |
| match_date | date | yes |
| created_at | timestamp | yes |

## Performance

Measured across 17 invocations (6 cold starts, 11 warm) on a 512 MB ARM64 Lambda with DuckDB v1.4.4 and 4 bundled extensions.

### Cold Start

| Metric | Avg | Min | Max |
|--------|-----|-----|-----|
| Init (runtime bootstrap) | 100 ms | 84 ms | 111 ms |
| Execution (DuckDB setup + query) | 5,769 ms | 4,707 ms | 7,920 ms |
| **Total cold start** | **5,869 ms** | **4,810 ms** | **8,019 ms** |

The bulk of cold-start time is DuckDB: loading 4 extensions from disk, creating the S3 credential chain, and attaching the Iceberg catalog. The Rust runtime init itself is under 111 ms.

### Warm Invocations

| Action | Avg | Min | Max | Samples |
|--------|-----|-----|-----|---------|
| Read (SELECT ... LIMIT 10) | 548 ms | 441 ms | 702 ms | 6 |
| Insert (INSERT + verify read) | 1,298 ms | 1,023 ms | 1,828 ms | 5 |

Each warm invocation re-initializes DuckDB in-memory, loads extensions, and attaches the catalog — there is no connection reuse across invocations. Inserts take longer because they also perform a verification read after writing.

### Memory

| Metric | Value |
|--------|-------|
| Allocated | 512 MB |
| Used (avg) | 161 MB (31%) |
| Used (max) | 166 MB (32%) |

Memory usage is consistent across cold and warm invocations at ~160 MB, leaving significant headroom at the 512 MB allocation.

### Configuration

| Setting | Value |
|---------|-------|
| Architecture | ARM64 (Graviton) |
| Runtime | `provided.al2023` (Rust) |
| DuckDB version | 1.4.4 |
| Extensions | httpfs, aws, avro, iceberg |
| Timeout | 2 minutes |
