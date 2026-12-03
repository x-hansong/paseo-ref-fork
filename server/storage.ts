import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  lastForkSelectionSchema,
  type LastForkSelection,
} from "../shared/contracts";
import {
  renderTranscriptWithIndex,
  type IndexAncestorLink,
  type StoredSnapshot,
} from "./timeline";

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

export function getPluginDataDir(): string {
  const base = process.env.PASEO_HOME || path.join(os.homedir(), ".paseo");
  return path.join(base, "plugin-data", "paseo-ref-fork");
}

export function getSnapshotsRootDir(): string {
  return path.join(getPluginDataDir(), "snapshots");
}

export function getLastSelectionPath(): string {
  return path.join(getPluginDataDir(), "last-selection.json");
}

export async function loadLastSelection(): Promise<LastForkSelection | null> {
  try {
    const raw = await readFile(getLastSelectionPath(), "utf8");
    const parsed = lastForkSelectionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function saveLastSelection(selection: LastForkSelection): Promise<void> {
  const validated = lastForkSelectionSchema.parse(selection);
  await mkdir(getPluginDataDir(), { recursive: true });
  await writeFile(getLastSelectionPath(), JSON.stringify(validated, null, 2), "utf8");
}

export async function clearLastSelection(): Promise<boolean> {
  try {
    await rm(getLastSelectionPath(), { force: true });
    return true;
  } catch {
    return false;
  }
}

function assertSafeForkId(forkId: string): void {
  if (!SAFE_ID_RE.test(forkId)) {
    throw new Error(`Invalid forkId: ${forkId}`);
  }
}

export async function saveSnapshot(
  snapshot: StoredSnapshot,
  exportTranscriptFile: boolean,
  priorAncestors?: readonly IndexAncestorLink[],
): Promise<{ snapshotPath: string; transcriptPath: string | null; indexPath: string | null }> {
  assertSafeForkId(snapshot.forkId);
  const dir = path.join(getSnapshotsRootDir(), snapshot.forkId);
  await mkdir(dir, { recursive: true });

  const snapshotPath = path.join(dir, "snapshot.json");
  await writeFile(snapshotPath, JSON.stringify(snapshot, null, 2), "utf8");

  let transcriptPath: string | null = null;
  let indexPath: string | null = null;
  if (exportTranscriptFile) {
    transcriptPath = path.join(dir, "parent-transcript.md");
    indexPath = path.join(dir, "index.md");
    const bundle = renderTranscriptWithIndex(snapshot, {
      transcriptPath,
      priorAncestors,
    });
    await Promise.all([
      writeFile(transcriptPath, bundle.transcriptMarkdown, "utf8"),
      writeFile(indexPath, bundle.indexMarkdown, "utf8"),
    ]);
  }

  return { snapshotPath, transcriptPath, indexPath };
}

export async function saveStandbyContext(forkId: string, content: string): Promise<string> {
  assertSafeForkId(forkId);
  const dir = path.join(getSnapshotsRootDir(), forkId);
  await mkdir(dir, { recursive: true });
  const standbyContextPath = path.join(dir, "standby-context.md");
  await writeFile(standbyContextPath, content, "utf8");
  return standbyContextPath;
}

export async function loadStandbyContext(filePath: string): Promise<string | null> {
  try {
    const text = await readFile(filePath, "utf8");
    const trimmed = text.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export async function loadSnapshotByPath(snapshotPath: string): Promise<StoredSnapshot | null> {
  try {
    const raw = await readFile(snapshotPath, "utf8");
    return JSON.parse(raw) as StoredSnapshot;
  } catch {
    return null;
  }
}

export async function loadSnapshotById(forkId: string): Promise<StoredSnapshot | null> {
  assertSafeForkId(forkId);
  const snapshotPath = path.join(getSnapshotsRootDir(), forkId, "snapshot.json");
  return loadSnapshotByPath(snapshotPath);
}

export async function resolveTranscriptPathIfExists(forkId: string): Promise<string | null> {
  assertSafeForkId(forkId);
  const transcriptPath = path.join(getSnapshotsRootDir(), forkId, "parent-transcript.md");
  try {
    await access(transcriptPath);
    return transcriptPath;
  } catch {
    return null;
  }
}

export async function resolveIndexPathIfExists(forkId: string): Promise<string | null> {
  assertSafeForkId(forkId);
  const indexPath = path.join(getSnapshotsRootDir(), forkId, "index.md");
  try {
    await access(indexPath);
    return indexPath;
  } catch {
    return null;
  }
}
