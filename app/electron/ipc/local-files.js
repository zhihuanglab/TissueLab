// File operations behind the desktop file manager.
const path = require('path');
const fs = require('fs').promises;

async function lstatOrNull(p) {
  try {
    return await fs.lstat(p, { bigint: true });
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

// True when `target` exists and is not `source` itself. A case-only rename
// ("a.svs" -> "A.svs") on a case-insensitive disk finds the item at both names.
async function takenByAnother(source, target) {
  const t = await lstatOrNull(target);
  if (!t) return false;
  const s = await lstatOrNull(source);
  return !(s && s.dev === t.dev && s.ino === t.ino);
}

/**
 * Rename an item inside its folder, like the service's rename:
 * - never replaces an existing item (fs.rename would, silently);
 * - a slide takes its `<slide>.zarr` analysis store along, so its results
 *   stay attached to it.
 */
async function renameLocalItem(oldPath, newPath) {
  // A rename stays in its folder. A name carrying a separator or '..'
  // ("x\..\..\a.svs" on Windows) would otherwise move the item elsewhere.
  if (typeof oldPath !== 'string' || typeof newPath !== 'string'
    || path.resolve(path.dirname(oldPath)) !== path.resolve(path.dirname(newPath))
    || path.basename(newPath) === '..' || path.basename(newPath) === '.') {
    throw new Error('Rename must keep the item in the same folder.');
  }
  if (path.resolve(oldPath) === path.resolve(newPath)) return true;

  const source = await lstatOrNull(oldPath);
  if (!source) throw new Error(`"${path.basename(oldPath)}" no longer exists.`);
  if (await takenByAnother(oldPath, newPath)) {
    throw new Error(`"${path.basename(newPath)}" already exists in this folder.`);
  }

  const oldZarr = !source.isDirectory() && await lstatOrNull(oldPath + '.zarr') ? oldPath + '.zarr' : null;
  const newZarr = oldZarr ? newPath + '.zarr' : null;
  if (oldZarr && await takenByAnother(oldZarr, newZarr)) {
    throw new Error(`"${path.basename(newZarr)}" already exists in this folder.`);
  }

  await fs.rename(oldPath, newPath);
  if (oldZarr) {
    try {
      await fs.rename(oldZarr, newZarr);
    } catch (err) {
      // Never leave the pair split: put the slide back, then report.
      await fs.rename(newPath, oldPath).catch(() => {});
      throw new Error(`Could not rename the analysis data of "${path.basename(oldPath)}": ${err.message}`);
    }
  }
  return true;
}

module.exports = { renameLocalItem };
