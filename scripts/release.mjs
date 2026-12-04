// Usage: npm run release            (bump, commit, tag, push)
//        npm run release -- --dry   (show what would happen)
// Bumps package.json 1.0.N -> 1.0.N+1 (shown in the app as v1.0N+1, e.g. v1.01, v1.02),
// commits only package.json, tags it, and pushes the branch and tag.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const dry = process.argv.includes('--dry');
const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

const pkgPath = new URL('../package.json', import.meta.url);
const raw = readFileSync(pkgPath, 'utf-8');
const pkg = JSON.parse(raw);
const [major, minor, patch] = pkg.version.split('.').map(Number);
const next = `${major}.${minor}.${patch + 1}`;
const tag = `v${major}.${String(patch + 1).padStart(2, '0')}`;

const staged = execSync('git diff --cached --name-only').toString().trim();
if (staged) {
  console.error(`Staged changes would be pulled into the release commit:\n${staged}\nCommit or unstage them first.`);
  process.exit(1);
}

console.log(`${pkg.version} -> ${next}  (tag ${tag})`);
if (dry) process.exit(0);

writeFileSync(pkgPath, raw.replace(`"version": "${pkg.version}"`, `"version": "${next}"`));
run('git add package.json');
run(`git commit -m "Release ${tag}" -- package.json`);
run(`git tag ${tag}`);
run('git push');
run(`git push origin ${tag}`);
