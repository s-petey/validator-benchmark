import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { getInstalledValidatorPackage } from "./installed-validator-package.js";
import { validators } from "./schemas/benchmarks.js";

const stableVersion = /^\d+\.\d+\.\d+(?:\+[\w.-]+)?$/;

function major(version: string) {
  return Number(version.split(".")[0]);
}

function registryName(name: string) {
  // TypeBox 1.x is published under the unscoped name.
  return name === "@sinclair/typebox" ? "typebox" : name;
}

function releaseLabel(name: string, version: string) {
  return `release:${name}@${major(version)}`;
}

function isNewStableMajor(installed: string[], version: string) {
  if (!stableVersion.test(version)) return false;
  const stableMajors = installed.filter((version) => stableVersion.test(version)).map(major);
  // A prerelease already in the benchmark should still get an alert when it goes stable.
  const threshold = stableMajors.length ? Math.max(...stableMajors) + 1 : Math.max(...installed.map(major));
  return major(version) >= threshold;
}

async function getInstalledVersions() {
  const installedByPackage = new Map<string, string[]>();
  for (const dependency of new Set(validators.map((validator) => validator.npmPackageName))) {
    const { name, version } = await getInstalledValidatorPackage(dependency);
    const packageName = registryName(name);
    const installed = installedByPackage.get(packageName) ?? [];
    installed.push(version);
    installedByPackage.set(packageName, installed);
  }
  return installedByPackage;
}

async function getUpgradeLabels(basePath: string, installed: Map<string, string[]>) {
  type LockedDependency = { from: string; version: string };
  const [base]: { dependencies: Record<string, LockedDependency> }[] = JSON.parse(await readFile(basePath, "utf8"));
  if (!base?.dependencies) throw new Error("Missing benchmark dependencies in base lockfile");
  const baseDependencies = Object.values(base.dependencies);
  const labels = new Set<string>();
  for (const [name, versions] of installed) {
    const previous = baseDependencies
      .filter((dependency) => registryName(dependency.from) === name)
      .map((dependency) => dependency.version);
    if (previous.length === 0) continue;
    for (const version of versions) {
      if (isNewStableMajor(previous, version)) labels.add(releaseLabel(name, version));
    }
  }
  return [...labels].sort();
}

async function findUpdates(installedByPackage: Map<string, string[]>) {
  return Promise.allSettled(
    Array.from(installedByPackage, async ([name, installed]) => {
      const endpoint = `https://registry.npmjs.org/${encodeURIComponent(name)}/latest`;
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`npm lookup for ${name} returned HTTP ${response.status}`);
      const release = (await response.json()) as { version?: unknown } | null;
      const version = release?.version;
      if (typeof version !== "string") throw new Error(`Missing npm latest version for ${name}`);
      return isNewStableMajor(installed, version) ? { name, installed, version } : null;
    }),
  );
}

async function main() {
  const installedVersions = await getInstalledVersions();
  const basePath = process.argv
    .find((arg) => arg.startsWith("--base-dependencies="))
    ?.slice("--base-dependencies=".length);
  if (basePath) {
    console.log(JSON.stringify(await getUpgradeLabels(basePath, installedVersions)));
    return;
  }

  const createIssues = process.argv.includes("--create-issues");
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  const assignee = process.env.VALIDATOR_UPDATE_ASSIGNEE ?? "";
  if (createIssues && (!repository || !assignee))
    throw new Error("Set GITHUB_REPOSITORY and VALIDATOR_UPDATE_ASSIGNEE to create issues.");

  let foundUpdate = false;
  for (const update of await findUpdates(installedVersions)) {
    if (update.status === "rejected") {
      console.error(update.reason);
      process.exitCode = 1;
      continue;
    }
    if (!update.value) continue;

    foundUpdate = true;
    const { name, installed, version } = update.value;
    const title = `Benchmark ${name} v${major(version)}`;
    console.log(`${title}: installed ${installed.join(", ")}; npm latest ${version}`);
    if (!createIssues) continue;

    const label = releaseLabel(name, version);
    const endpoint = `repos/${repository}/issues?state=all&labels=${encodeURIComponent(label)}`;
    const pages: { number: number; state: string; pull_request?: object }[][] = JSON.parse(
      execFileSync("gh", ["api", "--paginate", "--slurp", endpoint], { encoding: "utf8" }),
    );
    const existing = pages.flat().find((item) => !item.pull_request || item.state === "open");
    if (existing) {
      console.log(`${label} is already tracked by #${existing.number}.`);
      continue;
    }

    execFileSync("gh", ["label", "create", label, "--repo", repository, "--color", "5319e7", "--force"]);

    const body = [
      `[${name} ${version}](https://www.npmjs.com/package/${name}/v/${version}) is available on npm.`,
      `Installed benchmark versions: ${installed.map((version) => `\`${version}\``).join(", ")}.`,
      "Review the migration, update or add a benchmark adapter as needed, and run the validation tests.",
    ].join("\n\n");
    execFileSync(
      "gh",
      [
        "issue",
        "create",
        `--repo=${repository}`,
        `--assignee=${assignee}`,
        `--title=${title}`,
        `--body=${body}`,
        `--label=${label}`,
      ],
      {
        stdio: "inherit",
      },
    );
  }
  if (!foundUpdate && !process.exitCode) console.log("No new stable validator majors.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
