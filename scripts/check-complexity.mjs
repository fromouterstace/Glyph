import { ESLint } from 'eslint';
import { relative } from 'node:path';

// Use the repository's actual parser, scopes and ignores. A zero threshold is
// diagnostic only: it asks ESLint to report every function's score.
const eslint = new ESLint({
  overrideConfig: {
    rules: { complexity: ['error', { max: 0, variant: 'modified' }] },
  },
});
const results = await eslint.lintFiles('.');
const functions = [];
const otherErrors = [];
for (const result of results) {
  for (const message of result.messages) {
    const file = relative(process.cwd(), result.filePath);
    if (message.ruleId === 'complexity') {
      const score = Number(/complexity of (\d+)/.exec(message.message)?.[1]);
      if (!Number.isFinite(score))
        throw new Error('Unrecognized ESLint complexity report.');
      functions.push({ file, line: message.line, score });
    } else if (message.severity === 2) {
      otherErrors.push({ file, line: message.line, rule: message.ruleId });
    }
  }
}
if (!functions.length)
  throw new Error(
    'No functions measured; refusing an empty complexity report.',
  );
const findings = functions.filter(({ score }) => score > 12);
const report = {
  metric: 'ESLint modified cyclomatic complexity',
  limit: 12,
  filesScanned: results.length,
  functionsMeasured: functions.length,
  maximum: Math.max(...functions.map(({ score }) => score)),
  findings: findings.sort(
    (a, b) =>
      b.score - a.score || a.file.localeCompare(b.file) || a.line - b.line,
  ),
  otherErrors,
};
if (process.argv.includes('--json'))
  console.log(JSON.stringify(report, null, 2));
else {
  console.log(
    `${report.filesScanned} files; ${report.functionsMeasured} functions; maximum ${report.maximum}; ${findings.length} above 12.`,
  );
  for (const finding of findings)
    console.log(`${finding.file}:${finding.line}: complexity ${finding.score}`);
  if (otherErrors.length)
    console.error(`${otherErrors.length} other lint errors require attention.`);
}
if (findings.length || otherErrors.length) process.exitCode = 1;
