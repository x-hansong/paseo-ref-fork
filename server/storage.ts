import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { renderMarkdownTranscript, type StoredSnapshot } from "./timeline";

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

export function getSnapshotsRootDir(): string {
  const base = process.env.PASEO_HOME || path.join(os.homedir(), ".paseo");
  return path.join(base, "plugin-data", "paseo-ref-fork", "snapshots");
}

function assertSafeForkId(forkId: string): void {
  if (!SAFE_ID_RE.test(forkId)) {
    throw new Error(`Invalid forkId: ${forkId}`);
  }
}

export async function saveSnapshot(
  snapshot: StoredSnapshot,
  exportTranscriptFile: boolean,
): Promise<{ snapshotPath: string; transcriptPath: string | null }> {
  assertSafeForkId(snapshot.forkId);
  const dir = path.join(getSnapshotsRootDir(), snapshot.forkId);
  await mkdir(dir, { recursive: true });

  const snapshotPath = path.join(dir, "snapshot.json");
  await writeFile(snapshotPath, JSON.stringify(snapshot, null, 2), "utf8");

  let transcriptPath: string | null = null;
  if (exportTranscriptFile) {
    transcriptPath = path.join(dir, "parent-transcript.md");
    const markdown = renderMarkdownTranscript(snapshot);
    await writeFile(transcriptPath, markdown, "utf8");
  }

  return { snapshotPath, transcriptPath };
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
