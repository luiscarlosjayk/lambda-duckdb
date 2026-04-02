import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import { Environment } from "../types/environment";
import {
    aws_s3tables as s3tables,
    aws_lambda as lambda,
    aws_iam as iam,
} from "aws-cdk-lib";
import { RustLambdaFunctionBuilder } from "../constructs/lambda/rust-lambda-function-builder";
import { getNamePrefixed } from "../utils/prefix";

export interface DuckDBIcebergStackProps extends cdk.StackProps {
    environment: Environment;
}

export class DuckDBIcebergStack extends cdk.Stack {
    constructor(scope: Construct, id: string, props: DuckDBIcebergStackProps) {
        super(scope, id, props);

        const { environment } = props;

        /**
         * Settings
         */
        const removalPolicy =
            environment.envName === "prod"
                ? cdk.RemovalPolicy.RETAIN_ON_UPDATE_OR_DELETE
                : cdk.RemovalPolicy.DESTROY;
        const tablesNamespace = getNamePrefixed("tennis", environment, "_");
        const targetBucketName = getNamePrefixed("iceberg-bucket", environment);

        const DUCKDB_VERSION = "v1.4.4";
        const DUCKDB_PLATFORM = "linux_arm64";
        const EXTENSIONS_BASE = `https://extensions.duckdb.org/${DUCKDB_VERSION}/${DUCKDB_PLATFORM}`;
        const DUCKDB_EXTENSIONS = ["aws", "httpfs", "iceberg", "avro"];

        /**
         * S3 Tables — Bucket
         */
        const tableBucket = new s3tables.CfnTableBucket(this, "TablesBucket", {
            tableBucketName: targetBucketName,
        });
        tableBucket.applyRemovalPolicy(removalPolicy);

        /**
         * S3 Tables — Namespace
         */
        const s3TablesNamespace = new s3tables.CfnNamespace(
            this,
            "TablesNamespace",
            {
                namespace: tablesNamespace,
                tableBucketArn: tableBucket.attrTableBucketArn,
            },
        );

        /**
         * S3 Tables — match_stats table (Iceberg)
         */
        const matchStatsTable = new s3tables.CfnTable(
            this,
            "MatchStatsTable",
            {
                tableBucketArn: tableBucket.attrTableBucketArn,
                namespace: tablesNamespace,
                tableName: "match_stats",
                openTableFormat: "ICEBERG",
                icebergMetadata: {
                    icebergSchema: {
                        schemaFieldList: [
                            { name: "match_id", type: "string", required: true },
                            { name: "tournament", type: "string", required: true },
                            { name: "surface", type: "string", required: true },
                            { name: "player_name", type: "string", required: true },
                            { name: "opponent_name", type: "string", required: true },
                            { name: "sets_won", type: "int", required: true },
                            { name: "sets_lost", type: "int", required: true },
                            { name: "aces", type: "int", required: true },
                            { name: "double_faults", type: "int", required: true },
                            { name: "first_serve_pct", type: "double", required: false },
                            { name: "match_date", type: "date", required: true },
                            { name: "created_at", type: "timestamp", required: true },
                        ],
                    },
                },
            },
        );
        matchStatsTable.addDependency(s3TablesNamespace);

        /**
         * DuckDB Lambda — ad-hoc inserts and queries against S3 Tables
         */
        const duckDBLambdaBuilder = new RustLambdaFunctionBuilder(
            this,
            "DuckDBLambda",
            {
                environment,
                name: "duckdb",
            },
        )
            .withManifest("lambdas/duckdb")
            .withLogGroup()
            .withApplicationLogLevel(lambda.ApplicationLogLevel.INFO)
            .withDuration(cdk.Duration.minutes(2))
            .withMemorySize(512)
            .withEnvironmentVariables({
                RUST_ENV: environment.envName,
                RUST_LOG: environment.logLevel,
                DUCKDB_EXTENSION_DIR: "/var/task/duckdb_extensions",
            })
            .withBundling({
                environment: {
                    DUCKDB_LIB_DIR: `${process.cwd()}/../src/lambda/rust/lambdas/duckdb/duckdb_lib`,
                },
                commandHooks: {
                    beforeBundling(
                        inputDir: string,
                        _outputDir: string,
                    ): string[] {
                        const libDir = `${inputDir}/duckdb_lib`;
                        return [
                            `mkdir -p ${libDir}`,
                            `curl -sSfL https://github.com/duckdb/duckdb/releases/download/${DUCKDB_VERSION}/libduckdb-linux-arm64.zip -o ${libDir}/libduckdb.zip`,
                            `unzip -o ${libDir}/libduckdb.zip -d ${libDir}`,
                        ];
                    },
                    afterBundling(
                        inputDir: string,
                        outputDir: string,
                    ): string[] {
                        const extDir = `${outputDir}/duckdb_extensions`;
                        const cmds = [
                            `mkdir -p ${extDir}`,
                            `cp ${inputDir}/duckdb_lib/libduckdb.so ${outputDir}/`,
                        ];
                        for (const ext of DUCKDB_EXTENSIONS) {
                            cmds.push(
                                `curl -sSfL ${EXTENSIONS_BASE}/${ext}.duckdb_extension.gz -o ${extDir}/${ext}.duckdb_extension.gz`,
                                `gunzip -f ${extDir}/${ext}.duckdb_extension.gz`,
                            );
                        }
                        return cmds;
                    },
                },
            })
            .attachInlinePolicy(
                new iam.Policy(this, "DuckDBLambdaS3TablesPolicy", {
                    statements: [
                        new iam.PolicyStatement({
                            sid: "S3TablesReadWrite",
                            effect: iam.Effect.ALLOW,
                            actions: [
                                // Read
                                "s3tables:GetTableBucket",
                                "s3tables:GetNamespace",
                                "s3tables:ListNamespaces",
                                "s3tables:GetTable",
                                "s3tables:ListTables",
                                "s3tables:GetTableMetadataLocation",
                                "s3tables:GetTableData",
                                // Write
                                "s3tables:PutTableData",
                                "s3tables:UpdateTableMetadataLocation",
                            ],
                            resources: [
                                `arn:aws:s3tables:${this.region}:${this.account}:bucket/${targetBucketName}`,
                                `arn:aws:s3tables:${this.region}:${this.account}:bucket/${targetBucketName}/*`,
                            ],
                        }),
                    ],
                }),
            );

        duckDBLambdaBuilder.build();
    }
}
