const path = require('node:path');

// Identity comparison only. The caller must obtain both records from a trusted OS
// query, establish provenance at launch, and account for PID reuse and breakaway.
// This function never enumerates, signals, or terminates processes.
function matchesOwnedProcess(expected, observed, profile) {
  if (!expected || !observed || !path.win32.isAbsolute(profile || '') ||
      !Number.isSafeInteger(expected.pid) || expected.pid < 1 ||
      typeof expected.startTime !== 'string' || !expected.startTime ||
      typeof expected.executable !== 'string' || !path.win32.isAbsolute(expected.executable)) return false;
  if (observed.pid !== expected.pid || observed.startTime !== expected.startTime ||
      typeof observed.executable !== 'string' || !path.win32.isAbsolute(observed.executable)) return false;
  const normalize = p => path.win32.normalize(p).toLowerCase();
  const root = normalize(profile), exe = normalize(expected.executable);
  const relative = path.win32.relative(root, exe);
  return !!relative && relative !== '..' && !relative.startsWith('..\\') &&
    !path.win32.isAbsolute(relative) && normalize(observed.executable) === exe;
}
module.exports = { matchesOwnedProcess };
