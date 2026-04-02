use lambda_runtime::{run, service_fn, Error};

mod event_handler;
use event_handler::function_handler;

pub mod models;

#[tokio::main]
async fn main() -> Result<(), Error> {
    common::init_tracing_subscriber();

    run(service_fn(function_handler)).await
}
