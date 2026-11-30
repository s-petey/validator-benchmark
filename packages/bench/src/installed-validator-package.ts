import { readFile } from "node:fs/promises";

export async function getInstalledValidatorPackage(packageName: string): Promise<{ name: string; version: string }> {
  // Read the manifest directly: some packages don't export package.json.
  const manifest = new URL(`../../node_modules/${packageName}/package.json`, import.meta.url);
  const { name, version } = JSON.parse(await readFile(manifest, "utf-8"));
  if (typeof name !== "string" || typeof version !== "string") {
    throw new Error(`Missing name or version in ${manifest.pathname}`);
  }
  return { name, version };
}
