import * as nodePath from "node:path";

export const SRC_BASEPATH = "../../../src";
export const SRC_PATH = nodePath.join(__dirname, `${SRC_BASEPATH}`);
export const LAMBDA_BASEPATH = nodePath.join(
    __dirname,
    `${SRC_BASEPATH}/lambda`,
);
export const RUST_BASEPATH = `${LAMBDA_BASEPATH}/rust`;
