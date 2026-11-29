function hasRequiredCheck(checks, requiredAppId) {
  if (
    !Array.isArray(checks?.checks) ||
    !checks.checks.some(
      (check) =>
        check?.context === 'quality' &&
        Number.isSafeInteger(check?.app_id) &&
        Number.isSafeInteger(requiredAppId) &&
        requiredAppId > 0 &&
        check.app_id === requiredAppId,
    )
  )
    return false;
  return true;
}

function hasCurrentReview(reviews) {
  return (
    Number.isSafeInteger(reviews?.required_approving_review_count) &&
    reviews.required_approving_review_count >= 1 &&
    reviews.dismiss_stale_reviews === true
  );
}

function branchRequirements(policy, requiredAppId) {
  const checks = policy?.required_status_checks;
  const reviews = policy?.required_pull_request_reviews;
  return [
    [checks?.strict === true, 'outdated_branch_can_merge'],
    [
      hasRequiredCheck(checks, requiredAppId),
      'required_app_bound_quality_check_missing',
    ],
    [hasCurrentReview(reviews), 'review_enforcement_missing'],
    [policy?.enforce_admins?.enabled === true, 'administrators_can_bypass'],
    [
      policy?.allow_force_pushes?.enabled === false,
      'force_push_protection_unverified',
    ],
    [
      policy?.allow_deletions?.enabled === false,
      'branch_deletion_protection_unverified',
    ],
    [
      policy?.required_conversation_resolution?.enabled === true,
      'unresolved_conversations_can_merge',
    ],
  ];
}

export function evaluateBranchProtection(policy, requiredAppId) {
  const reviews = policy?.required_pull_request_reviews;
  const issues = branchRequirements(policy, requiredAppId)
    .filter(([valid]) => !valid)
    .map(([, issue]) => issue);
  const allowances = reviews?.bypass_pull_request_allowances;
  for (const type of ['users', 'teams', 'apps'])
    if (!Array.isArray(allowances?.[type]) || allowances[type].length > 0)
      issues.push(`review_bypass_${type}_present`);
  return { verified: issues.length === 0, issues };
}

export async function inspectBranchProtection({
  repository,
  branch = 'main',
  token,
  fetchImpl = fetch,
}) {
  if (
    !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository ?? '') ||
    typeof branch !== 'string' ||
    !branch ||
    branch.length > 255 ||
    !token
  )
    throw new Error(
      'Repository, branch and authorized GitHub credentials are required.',
    );
  const [policy, actionsApp] = await Promise.all([
    readGitHubJson(
      `/repos/${repository}/branches/${encodeURIComponent(branch)}/protection`,
      token,
      fetchImpl,
    ),
    readGitHubJson('/apps/github-actions', token, fetchImpl),
  ]);
  return evaluateBranchProtection(policy, actionsApp.id);
}

async function readGitHubJson(path, token, fetchImpl) {
  const response = await fetchImpl(`https://api.github.com${path}`, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    },
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok)
    throw new Error(
      'Branch protection could not be verified; inspect permissions and repository rules.',
    );
  return response.json();
}
