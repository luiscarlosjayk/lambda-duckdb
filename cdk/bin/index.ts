#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { loadEnvFile } from "../lib/utils/load-env";
import { getEnvironment } from "../lib/config/environments";
import { DuckDBIcebergStack } from "../lib/stacks/duckdb-iceberg";
import { getNamePrefixed } from "../lib/utils/prefix";

// Load .env file
loadEnvFile();

/**
 * Settings
 */
const AWS_ACCOUNT = process.env.AWS_ACCOUNT || process.env.CDK_DEFAULT_ACCOUNT;
const AWS_REGION = process.env.AWS_REGION || process.env.CDK_DEFAULT_REGION;
const PROJECT_OWNER = process.env.PROJECT_OWNER
    ? { OWNER: process.env.PROJECT_OWNER }
    : null;

const environment = getEnvironment();
const app = new cdk.App();
const env = {
    account: AWS_ACCOUNT,
    region: AWS_REGION,
};
const tags = {
    ...PROJECT_OWNER,
    APP: environment.appName,
    Name: environment.appName,
};

/**
 * Stacks
 */
const stackName = getNamePrefixed("duckdb-iceberg", environment);
new DuckDBIcebergStack(app, "DuckDBIceberg", {
    stackName,
    environment,
    env,
    tags: {
        ...tags,
        STACK: stackName,
    },
});

app.synth();
