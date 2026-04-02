use crate::models::MatchStats;
use duckdb::{Connection, Result};
use lambda_runtime::{Error, LambdaEvent};
use serde_json::Value;

pub(crate) async fn function_handler(event: LambdaEvent<Value>) -> Result<(), Error> {
    let payload = event.payload;
    tracing::info!("Payload: {:?}", payload);

    let table_arn = payload
        .get("table_arn")
        .ok_or("Missing table_arn parameter")?
        .as_str()
        .ok_or("table_arn must be a string")?;
    let table_name = payload
        .get("table_name")
        .ok_or("Missing table_name parameter")?
        .as_str()
        .ok_or("table_name must be a string")?;
    let namespace = payload
        .get("namespace")
        .ok_or("Missing namespace parameter")?
        .as_str()
        .ok_or("namespace must be a string")?;
    let action = payload
        .get("action")
        .and_then(|v| v.as_str())
        .unwrap_or("read");

    let mut config = duckdb::Config::default();
    config = config.allow_unsigned_extensions()?;

    let conn = Connection::open_in_memory_with_flags(config)?;

    let ext_dir = std::env::var("DUCKDB_EXTENSION_DIR")
        .unwrap_or_else(|_| "/var/task/duckdb_extensions".to_string());

    // Basic DuckDB configuration for an air-gapped Lambda environment
    conn.execute_batch("SET autoinstall_known_extensions = false;")?;
    conn.execute_batch("SET autoload_known_extensions = false;")?;
    conn.execute_batch("SET allow_extensions_metadata_mismatch = true;")?;
    // Point to the directory containing our bundled extensions
    conn.execute_batch(&format!("SET extension_directory = '{}';", ext_dir))?;

    // Load extensions manually from the bundled directory.
    // Order matters: iceberg depends on avro, and aws depends on httpfs.
    for ext in &["httpfs", "aws", "avro", "iceberg"] {
        let path = format!("{ext_dir}/{ext}.duckdb_extension");
        if !std::path::Path::new(&path).exists() {
            return Err(format!("Extension file not found: {path}").into());
        }
        conn.execute_batch(&format!("LOAD '{}';", path))?;
        tracing::info!("Loaded {} extension", ext);
    }

    // Configure S3 access using Lambda's IAM role
    conn.execute(
        "
        CREATE SECRET (
            TYPE s3,
            PROVIDER credential_chain
        );
    ",
        [],
    )?;

    // Attach S3 Tables bucket as an Iceberg catalog
    conn.execute(
        &format!(
            "
        ATTACH '{table_arn}' AS my_catalog (
           TYPE iceberg,
           ENDPOINT_TYPE s3_tables
        );
    "
        ),
        [],
    )?;
    tracing::info!("Attached iceberg catalog: {}", table_arn);

    match action {
        "insert" => {
            conn.execute(
                &format!(
                    "INSERT INTO my_catalog.{namespace}.{table_name} VALUES (
                        'AO-2025-F-001',
                        'Australian Open',
                        'Hard',
                        'Jannik Sinner',
                        'Alexander Zverev',
                        3, 0, 8, 2, 0.65,
                        '2025-01-26'::DATE,
                        CURRENT_TIMESTAMP
                    );"
                ),
                [],
            )?;
            tracing::info!("Inserted test record into {namespace}.{table_name}");

            let mut stmt = conn.prepare(&format!(
                "SELECT match_id, tournament, surface, player_name, opponent_name,
                        sets_won, sets_lost, aces, double_faults, first_serve_pct,
                        match_date, created_at
                 FROM my_catalog.{namespace}.{table_name}
                 WHERE match_id = 'AO-2025-F-001'
                 LIMIT 10"
            ))?;

            let rows_iter = stmt.query_map([], |row: &duckdb::Row| {
                Ok(MatchStats {
                    match_id: row.get(0)?,
                    tournament: row.get(1)?,
                    surface: row.get(2)?,
                    player_name: row.get(3)?,
                    opponent_name: row.get(4)?,
                    sets_won: row.get(5)?,
                    sets_lost: row.get(6)?,
                    aces: row.get(7)?,
                    double_faults: row.get(8)?,
                    first_serve_pct: row.get(9)?,
                    match_date: row.get(10)?,
                    created_at: row.get(11)?,
                })
            })?;

            for row in rows_iter {
                let stats = row?;
                tracing::info!("Verified inserted record - MatchStats: {:?}", stats);
            }
        }
        _ => {
            let mut stmt = conn.prepare(&format!(
                "SELECT match_id, tournament, surface, player_name, opponent_name,
                        sets_won, sets_lost, aces, double_faults, first_serve_pct,
                        match_date, created_at
                 FROM my_catalog.{namespace}.{table_name}
                 LIMIT 10"
            ))?;

            let rows_iter = stmt.query_map([], |row: &duckdb::Row| {
                Ok(MatchStats {
                    match_id: row.get(0)?,
                    tournament: row.get(1)?,
                    surface: row.get(2)?,
                    player_name: row.get(3)?,
                    opponent_name: row.get(4)?,
                    sets_won: row.get(5)?,
                    sets_lost: row.get(6)?,
                    aces: row.get(7)?,
                    double_faults: row.get(8)?,
                    first_serve_pct: row.get(9)?,
                    match_date: row.get(10)?,
                    created_at: row.get(11)?,
                })
            })?;

            for row in rows_iter {
                let stats = row?;
                tracing::info!("Query result - MatchStats: {:?}", stats);
            }
        }
    }

    Ok(())
}
