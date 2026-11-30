set -euo pipefail          # without this the pipeline below fails open: see the note after
V="${V:-15.2.9}"

# 1. advisory-database set, with each advisory's own fix floors on the 15.5 and 16 lines
echo "## step 1: OSV advisories affecting next@$V (severity, id, 15.5 fix floors, 16 fix floors)"
curl -fsS -X POST https://api.osv.dev/v1/query \
  -d "{\"package\":{\"name\":\"next\",\"ecosystem\":\"npm\"},\"version\":\"$V\"}" \
  | jq -r '(.vulns // [])[] | . as $v | [ $v.database_specific.severity, $v.id,
    ([$v.affected[].ranges[].events[].fixed // empty | select(startswith("15.5."))] | join(",")),
    ([$v.affected[].ranges[].events[].fixed // empty | select(startswith("16."))] | join(",")) ] | @tsv' \
  | sort

# 2. repository-only advisories - published by vercel/next.js before OSV and the
# GitHub advisory database ingest them, so step 1 and pnpm audit cannot see them.
# grep exits 1 on no match, which is a valid result here, so allow only that code.
# --paginate is load-bearing, not redundant with per_page=100: without it everything past
# the first page is dropped with no error and the script still exits 0. The repository
# publishes 61 advisories today, so nothing is lost yet - it fails open the day it passes 100.
echo "## step 2: vercel/next.js repository advisories, critical|high (severity, ghsa, vulnerable ranges)"
gh api --paginate "repos/vercel/next.js/security-advisories?per_page=100" \
  --jq '.[] | select(.state=="published") | [.severity, .ghsa_id, (.vulnerabilities|map(.vulnerable_version_range)|join("; "))] | @tsv' \
  | { grep -E 'critical|high' || [ $? -eq 1 ]; }

# 3. npm deprecation for the candidate - empty output means not deprecated
echo "## step 3: npm deprecation notice for next@$V (empty = not deprecated)"
npm view "next@$V" deprecated
echo "## done, exit 0"
