import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getInstalledValidatorPackage } from "./installed-validator-package.js";
import { runBench } from "./runBench.js";
import { type HistoryData, HistoryDataSchema, type TableResult } from "./schemas/bench.schemas.js";
import { validators } from "./schemas/benchmarks.js";

const historyDir = path.resolve(import.meta.dirname, "../../../../apps/web/src/data/history");

function historyPath(packageName: string) {
  return path.join(historyDir, `${packageName.replace(/[^a-zA-Z0-9-]/g, "_")}.json`);
}

async function readHistory(packageName: string): Promise<HistoryData> {
  try {
    const content = await fs.readFile(historyPath(packageName), "utf-8");
    return HistoryDataSchema.parse(JSON.parse(content));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`Could not read benchmark history for ${packageName}`, { cause: error });
  }
}

async function main() {
  const args = process.argv.slice(2);
  const overrideFlags = ["--override", "--force", "-f"];
  const hasOverride = args.some((arg) => overrideFlags.includes(arg));
  const newVersionsOnly = args.includes("--new-versions-only");

  const cleanArgs = args.filter((arg) => !overrideFlags.includes(arg) && arg !== "--new-versions-only");

  let packageNames: string[] = [];

  const packagesIndex = cleanArgs.indexOf("--packages");
  if (packagesIndex !== -1) {
    packageNames = cleanArgs.slice(packagesIndex + 1);
  }

  if (packageNames.length === 0) {
    // Deduplicate and get all npm package names from the validators list
    packageNames = Array.from(new Set(validators.map((v) => v.npmPackageName)));
  }

  const todayStr = new Date().toISOString().split("T")[0];

  const tasksToRun: string[] = [];
  const packageVersions: Record<string, { pkgName: string; version: string }> = {};
  const historyCache: Record<string, HistoryData> = {};

  for (const pkgName of new Set(packageNames)) {
    const matchingValidators = validators.filter((v) => v.npmPackageName === pkgName);
    if (matchingValidators.length === 0) {
      console.warn(`Unknown package ${pkgName}. Skipping...`);
      continue;
    }

    const { version } = await getInstalledValidatorPackage(pkgName);
    const singleHistoryData = await readHistory(pkgName);
    historyCache[pkgName] = singleHistoryData;

    for (const validatorInfo of matchingValidators) {
      const alreadyRecorded = singleHistoryData[pkgName]?.[version]?.some(
        (record) =>
          record.metrics["Task name"] === validatorInfo.name &&
          (newVersionsOnly || record.date.split("T")[0] === todayStr),
      );
      if (!hasOverride && alreadyRecorded) {
        console.log(`Skipping ${validatorInfo.name} (${version}): already recorded${newVersionsOnly ? "" : " today"}.`);
        continue;
      }

      tasksToRun.push(validatorInfo.name);
      packageVersions[validatorInfo.name] = { pkgName, version };
    }
  }

  if (tasksToRun.length === 0) {
    console.log("No benchmarks to run.");
    return;
  }

  console.log("Running benchmarks for:", tasksToRun.join(", "));

  // Default values for time and iterations
  const time = 500;
  const iterations = 10;

  const results = await runBench(time, iterations, (v) => console.log(`Progress: ${v}`), tasksToRun);

  const timestamp = new Date().toISOString();

  // Group results by package so we write to individual history files
  const resultsByPackage: Record<string, { version: string; result: TableResult }[]> = {};

  for (const result of results) {
    const taskName = result["Task name"];
    const versionInfo = packageVersions[taskName];
    if (!versionInfo) continue;

    const { pkgName, version } = versionInfo;

    let packageGroup = resultsByPackage[pkgName];
    if (!packageGroup) {
      packageGroup = [];
      resultsByPackage[pkgName] = packageGroup;
    }
    packageGroup.push({ version, result });
  }

  await fs.mkdir(historyDir, { recursive: true });

  for (const [pkgName, items] of Object.entries(resultsByPackage)) {
    const singleHistoryData = historyCache[pkgName] ?? {};

    let pkgData = singleHistoryData[pkgName];
    if (!pkgData) {
      pkgData = {};
      singleHistoryData[pkgName] = pkgData;
    }

    for (const { version, result } of items) {
      let versionRuns = pkgData[version];
      if (!versionRuns) {
        versionRuns = [];
        pkgData[version] = versionRuns;
      }

      versionRuns.push({
        date: timestamp,
        metrics: result,
      });
    }

    const packageHistoryPath = historyPath(pkgName);
    const temporaryPath = `${packageHistoryPath}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporaryPath, `${JSON.stringify(singleHistoryData, null, 2)}\n`);
      await fs.rename(temporaryPath, packageHistoryPath);
    } finally {
      await fs.rm(temporaryPath, { force: true });
    }
  }

  console.log("Benchmark results saved to separate history files.");
}

main().catch((err) => {
  console.error("Fatal error running CLI:", err);
  process.exit(1);
});
