#!/usr/bin/env node
// The "comment GUIDE and I'll send it to you" automation, decided while scripting and saved with the reel.
// Writes <output-dir>/comment-dm.json; Reel Studio turns it into a live comment → DM rule by itself once the reel's
// Instagram post is up and linked to the reel (see references/comment-dm.md).
//
//   node comment-dm.mjs --dir <output-dir> --keyword GUIDE --message "Here's the guide 👇" \
//        [--link https://… --button "Open guide"] [--no-follow-gate] [--opener "…"] [--follow-ask "…"] \
//        [--send-label "Send me the link"] [--followed-label "Following"] [--reply "Sent! Check your DMs|Check your DMs 👀"]
//   node comment-dm.mjs --dir <output-dir> --check        (validate the file + that the script and caption say the keyword)
//
// Exit code is always 0; read `ok` in the JSON line.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { done, fail, parseArgs } from './lib/common.mjs';

const args = parseArgs();
const FILE = 'comment-dm.json';

function validate(c) {
  const errors = [];
  const s = (v) => (typeof v === 'string' ? v.trim() : '');
  if (!s(c.keyword) || s(c.keyword).length > 60) errors.push('keyword: 1–60 characters');
  if (!s(c.message)) errors.push('message is empty');
  if (s(c.message).length > (c.link ? 640 : 1000)) errors.push(`message: at most ${c.link ? 640 : 1000} characters`);
  if (c.link && !/^https:\/\/\S+$/.test(c.link)) errors.push('link must be an https:// URL');
  for (const k of ['button', 'sendLabel', 'followedLabel']) if (s(c[k]).length > 20) errors.push(`${k}: at most 20 characters (Instagram button)`);
  for (const k of ['opener', 'followAsk']) if (s(c[k]).length > 640) errors.push(`${k}: at most 640 characters`);
  return errors;
}

// The spoken script and the caption must ask for the exact keyword, or nobody comments the word the rule waits for.
function mentions(dir, keyword) {
  const words = keyword.split(',').map((k) => k.trim().toLowerCase()).filter((k) => k && k !== '*');
  const check = (name) => {
    const p = [join(dir, name), join(dir, 'build', name)].find(existsSync);
    if (!p) return { file: name, found: null };
    const text = readFileSync(p, 'utf8').toLowerCase();
    return { file: name, found: words.some((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}\\p{N}]|$)`, 'u').test(text)) };
  };
  return [check('script.txt'), check('youtube.txt')];
}

try {
  const dir = resolve(String(args.dir ?? ''));
  if (!args.dir || !existsSync(dir)) fail('--dir <output-dir> is required and must exist');
  const path = join(dir, FILE);

  if (args.check) {
    if (!existsSync(path)) done({ ok: true, present: false, note: 'no comment-dm.json: this reel has no comment → DM automation' });
    const c = JSON.parse(readFileSync(path, 'utf8'));
    const errors = validate(c);
    const seen = mentions(dir, c.keyword ?? '');
    for (const m of seen) if (m.found === false) errors.push(`${m.file} never says the keyword "${c.keyword}"`);
    done({ ok: errors.length === 0, present: true, path, config: c, errors });
  }

  const config = {
    keyword: String(args.keyword ?? '').trim(),
    message: String(args.message ?? '').trim(),
    ...(args.link ? { link: String(args.link).trim(), button: String(args.button ?? 'Open link').trim() } : {}),
    followGate: !args['no-follow-gate'],
    ...(args.opener ? { opener: String(args.opener) } : {}),
    ...(args['follow-ask'] ? { followAsk: String(args['follow-ask']) } : {}),
    ...(args['send-label'] ? { sendLabel: String(args['send-label']) } : {}),
    ...(args['followed-label'] ? { followedLabel: String(args['followed-label']) } : {}),
    ...(args.reply ? { reply: String(args.reply).split('|').map((r) => r.trim()).filter(Boolean) } : {}),
  };
  const errors = validate(config);
  if (errors.length) fail(errors.join('; '));
  writeFileSync(path, JSON.stringify(config, null, 2) + '\n');
  const seen = mentions(dir, config.keyword);
  done({
    ok: true,
    path,
    config,
    warnings: seen.filter((m) => m.found === false).map((m) => `${m.file} doesn't say "${config.keyword}" yet`),
  });
} catch (err) {
  fail(err.message);
}
