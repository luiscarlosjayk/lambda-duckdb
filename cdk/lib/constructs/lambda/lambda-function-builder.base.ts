import * as cdk from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import { Construct } from "constructs";
import { Environment } from "../../types/environment";
import { NotUndefined } from "../../types/utility";
import { getNamePrefixed } from "../../utils/prefix";

export interface IFunctionProps {
    name: string;
    environment: Environment;
}

export abstract class LambdaFunctionBuilder<
    T extends lambda.IFunction,
> extends Construct {
    protected _id: string;
    protected _name: string;
    protected _lambdaName: string;
    protected _environment: Environment;
    protected _logGroup?: lambda.FunctionProps["logGroup"];
    protected _role: NotUndefined<lambda.FunctionProps, "role">;
    protected _lambda: T;
    protected _duration?: lambda.FunctionProps["timeout"];
    protected _memorySize?: lambda.FunctionProps["memorySize"];
    protected _concurrency?: lambda.FunctionProps["reservedConcurrentExecutions"];
    protected _environmentVariables: NotUndefined<
        lambda.FunctionProps,
        "environment"
    >;
    protected _layers?: lambda.FunctionProps["layers"];
    protected _runtime: lambda.Runtime;
    protected _systemLogLevel: lambda.SystemLogLevel;
    protected _applicationLogLevel: lambda.ApplicationLogLevel;
    protected _loggingFormat: lambda.LoggingFormat;

    abstract build(): T;

    constructor(
        scope: Construct,
        id: string,
        name: string,
        environment: Environment,
    ) {
        super(scope, id);

        this._id = id;
        this._name = name;
        this._environment = environment;
        this._lambdaName = getNamePrefixed(name, environment);
        this._environmentVariables = {};
        this.withLoggingFormat(lambda.LoggingFormat.JSON);
        this._role = new iam.Role(this, `Role${id}`, {
            assumedBy: new iam.CompositePrincipal(
                new iam.ServicePrincipal("lambda.amazonaws.com"),
            ),
        });

        const defaultPolicyStatements =
            this.createDefaultLambdaPolicyStatementProps();
        this._role.attachInlinePolicy(
            new iam.Policy(this, `DefaultPolicy${id}`, {
                statements: defaultPolicyStatements.map(
                    ({ effect, resources, actions }) =>
                        new iam.PolicyStatement({
                            effect,
                            resources,
                            actions,
                        }),
                ),
            }),
        );

        return this;
    }

    withLogGroup(name?: string): this {
        if (this._logGroup) {
            throw new Error("Log group already set");
        }

        const logGroupName = name ?? `/aws/lambda/${this._lambdaName}`;
        this._logGroup = new logs.LogGroup(this, `LogGroup${this._id}`, {
            logGroupName,
            removalPolicy: cdk.RemovalPolicy.DESTROY,
            retention: logs.RetentionDays.ONE_WEEK,
        });

        return this;
    }

    withSystemLogLevel(level: lambda.SystemLogLevel): this {
        this._systemLogLevel = level;
        return this;
    }

    withApplicationLogLevel(level: lambda.ApplicationLogLevel): this {
        this._applicationLogLevel = level;
        return this;
    }

    withLoggingFormat(format: lambda.LoggingFormat): this {
        this._loggingFormat = format;
        return this;
    }

    withDuration(duration: cdk.Duration): this {
        this._duration = duration;
        return this;
    }

    withMemorySize(memorySizeInMB: number): this {
        this._memorySize = memorySizeInMB;
        return this;
    }

    withConcurrency(reservedConcurrentExecutions: number): this {
        this._concurrency = reservedConcurrentExecutions;
        return this;
    }

    withEnvironmentVariables(
        environmentVariables: NotUndefined<lambda.FunctionProps, "environment">,
    ): this {
        this._environmentVariables = {
            ...this._environmentVariables,
            ...environmentVariables,
        };
        return this;
    }

    withEnvironmentVariable(name: string, value: string): this {
        this._environmentVariables[name] = value;
        return this;
    }

    withRuntime(runtime: lambda.Runtime): this {
        this._runtime = runtime;
        return this;
    }

    withLayers(layers: NotUndefined<lambda.FunctionProps, "layers">): this {
        this._layers = layers;
        return this;
    }

    attachInlinePolicy(policy: iam.Policy): this {
        this._role.attachInlinePolicy(policy);
        return this;
    }

    get role(): iam.IRole {
        return this._role;
    }

    protected createDefaultLambdaPolicyStatementProps(): iam.PolicyStatementProps[] {
        return [
            {
                effect: iam.Effect.ALLOW,
                resources: ["*"],
                actions: [
                    "logs:CreateLogGroup",
                    "logs:CreateLogStream",
                    "logs:DescribeLogGroups",
                    "logs:DescribeLogStreams",
                    "logs:PutLogEvents",
                ],
            },
        ];
    }
}
