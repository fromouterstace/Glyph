import { inspectBranchProtection } from './lib/branch-protection.mjs';

try {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  const result = await inspectBranchProtection({
    repository: args[0],
    branch: args[1] ?? 'main',
    token: process.env.GITHUB_TOKEN,
  });
  console.log(JSON.stringify(result));
  process.exitCode = result.verified ? 0 : 1;
} catch {
  console.error(
    JSON.stringify({
      verified: false,
      issues: ['remote_branch_protection_unverified'],
    }),
  );
  process.exitCode = 1;
}
