#!/usr/bin/env node
/**
 * 发布前自检：飞书仪表盘插件只接受相对路径，且 dist 里不能混入上一版遗留文件。
 *
 * 检查项：
 *  1. dist/index.html 存在且引用的 script/link 全部以 ./ 开头、文件真实存在；
 *  2. 从入口 chunk 出发跟进 import(...) / from"./..." 动态依赖，动态 chunk 也要存在；
 *  3. dist 里没有被任何入口或动态依赖引用的文件（陈货），默认告警，--strict 视为失败。
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const strict = process.argv.includes('--strict');
const problems = [];
const warnings = [];

if (!existsSync(join(dist, 'index.html'))) {
  console.error('✗ dist/index.html 不存在，先执行 vite build');
  process.exit(1);
}

const entry = await readFile(join(dist, 'index.html'), 'utf8');
const refs = [...entry.matchAll(/(?:src|href)\s*=\s*"([^"]*)"/g)].map(match => match[1]);

if (!refs.length) problems.push('index.html 里没有找到任何 src/href 引用');

const reachable = new Set();
for (const ref of refs) {
  if (/^(data:|blob:|#)/.test(ref)) continue; // 内联资源与锚点不算外部依赖
  if (/^(https?:)?\/\//.test(ref) || ref.startsWith('/')) {
    problems.push(`index.html 使用了绝对/外链地址：${ref}`);
    continue;
  }
  if (!ref.startsWith('./')) {
    problems.push(`index.html 的引用必须以 ./ 开头：${ref}`);
    continue;
  }
  const file = join(dist, ref.replace(/^\.\//, ''));
  if (!existsSync(file)) {
    problems.push(`index.html 引用了不存在的文件：${ref}`);
    continue;
  }
  reachable.add(resolve(file));
}

// 跟进 JS chunk 之间的相对 import，找出真正会被加载的文件。
const queue = [...reachable].filter(file => file.endsWith('.js'));
while (queue.length) {
  const file = queue.pop();
  const code = await readFile(file, 'utf8');
  // 打包器可能用单引号、双引号或模板字符串写动态 import，三种都要跟进。
  for (const match of code.matchAll(/(?:import\(\s*|from\s*)["'`](\.\.?\/[^"'`]+)["'`]/g)) {
    const target = resolve(dirname(file), match[1]);
    if (reachable.has(target)) continue;
    if (existsSync(target)) {
      reachable.add(target);
      if (target.endsWith('.js')) queue.push(target);
    } else {
      problems.push(`${file.replace(root, '.')} 依赖的 ${match[1]} 不存在`);
    }
  }
}

async function walk(directory) {
  const result = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const full = join(directory, item.name);
    if (item.isDirectory()) result.push(...(await walk(full)));
    else result.push(full);
  }
  return result;
}

const files = await walk(dist);
const stale = files.filter(file => !reachable.has(resolve(file)) && !file.endsWith('index.html'));

for (const file of stale) {
  const size = (await stat(file)).size;
  warnings.push(`未被引用的遗留文件：${file.replace(dist, 'dist')}（${(size / 1024).toFixed(1)} KB）`);
}

let total = 0;
for (const file of files) total += (await stat(file)).size;
console.log(`dist 共 ${files.length} 个文件，${(total / 1024 / 1024).toFixed(2)} MB，入口可达 ${reachable.size} 个`);

if (warnings.length) {
  console.warn('\n⚠ 警告');
  warnings.forEach(item => console.warn(`  - ${item}`));
  if (strict) problems.push(...warnings);
}

if (problems.length) {
  console.error('\n✗ 自检未通过');
  problems.forEach(item => console.error(`  - ${item}`));
  process.exit(1);
}

console.log('\n✓ dist 自检通过（相对路径、文件存在、无陈货）');
