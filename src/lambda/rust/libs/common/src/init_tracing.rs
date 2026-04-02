use lambda_runtime::tracing::{self, subscriber::EnvFilter};

pub fn init_tracing_subscriber() {
    tracing::subscriber::fmt()
        .json()
        .with_env_filter(EnvFilter::from_default_env())
        .with_current_span(false)
        .with_ansi(false) // no colors
        .without_time() // no timestamps
        .with_target(false)
        .init();
}
