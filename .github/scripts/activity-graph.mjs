// Draws profile/activity-graph.svg: contributions per day over the last 31 days, as an area chart in
// the Tokyo Night colours of the other cards. It replaces github-readme-activity-graph.vercel.app,
// whose public deployment was switched off (402 DEPLOYMENT_DISABLED, December 2026).
//
// Usage: GITHUB_TOKEN=... node .github/scripts/activity-graph.mjs <user> <output.svg>
// Exits with 1 when GitHub doesn't answer, so the workflow keeps the committed graph.
import { writeFileSync } from 'node:fs';

const [user = 'm-bonanno', out = 'profile/activity-graph.svg'] = process.argv.slice(2);
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.error('GITHUB_TOKEN is not set');
  process.exit(1);
}

const DAYS = 31;
const to = new Date();
const from = new Date(to.getTime() - (DAYS - 1) * 86_400_000);
from.setUTCHours(0, 0, 0, 0);

const query = `query ($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    contributionsCollection(from: $from, to: $to) {
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
    }
  }
}`;

// GitHub sometimes refuses calendar queries for their cost (RESOURCE_LIMITS_EXCEEDED): try again
async function calendar() {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch('https://api.github.com/graphql', {
        method: 'POST',
        headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': user },
        body: JSON.stringify({ query, variables: { login: user, from: from.toISOString(), to: to.toISOString() } }),
      });
      const body = await res.json();
      const weeks = body?.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
      if (res.ok && weeks) return weeks.flatMap((w) => w.contributionDays);
      throw new Error(`${res.status} ${JSON.stringify(body?.errors ?? body).slice(0, 300)}`);
    } catch (e) {
      if (attempt === 4) throw e;
      console.warn(`attempt ${attempt} failed: ${e.message}`);
      await new Promise((r) => setTimeout(r, attempt * 15_000));
    }
  }
}

let days;
try {
  days = (await calendar()).slice(-DAYS);
} catch (e) {
  console.error(`GitHub didn't give the calendar: ${e.message}`);
  process.exit(1);
}

const W = 1000, H = 360;
const left = 70, right = 30, top = 70, bottom = 60;
const plotW = W - left - right, plotH = H - top - bottom;
const C = { bg: '#1a1b27', title: '#70a5fd', line: '#70a5fd', point: '#bf91f3', text: '#38bdae', grid: '#414868' };

const max = Math.max(...days.map((d) => d.contributionCount), 1);
// A round step for the scale (1, 2 or 5 times a power of ten), so the top is near the busiest day
const raw = Math.max(max / 5, 1);
const power = 10 ** Math.floor(Math.log10(raw));
const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw);
const yMax = step * Math.ceil(max / step);
const x = (i) => left + (days.length === 1 ? plotW / 2 : (i * plotW) / (days.length - 1));
const y = (n) => top + plotH - (n / yMax) * plotH;
const r1 = (n) => Math.round(n * 10) / 10;

const points = days.map((d, i) => `${r1(x(i))},${r1(y(d.contributionCount))}`);
const line = `M${points.join(' L')}`;
const area = `${line} L${r1(x(days.length - 1))},${top + plotH} L${left},${top + plotH} Z`;
const total = days.reduce((s, d) => s + d.contributionCount, 0);

const grid = [];
for (let v = 0; v <= yMax; v += step) {
  grid.push(`<line x1="${left}" x2="${W - right}" y1="${r1(y(v))}" y2="${r1(y(v))}" stroke="${C.grid}" stroke-width="1" stroke-dasharray="${v ? '4 4' : '0'}"/>`);
  grid.push(`<text x="${left - 12}" y="${r1(y(v)) + 4}" text-anchor="end" class="axis">${v}</text>`);
}
const labels = days.map((d, i) => `<text x="${r1(x(i))}" y="${top + plotH + 22}" text-anchor="middle" class="axis">${Number(d.date.slice(8))}</text>`);
const dots = days.map((d, i) => `<circle cx="${r1(x(i))}" cy="${r1(y(d.contributionCount))}" r="3.5" fill="${C.point}"><title>${d.date}: ${d.contributionCount}</title></circle>`);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="title desc">
  <title id="title">${user}'s contributions in the last ${DAYS} days</title>
  <desc id="desc">${total} contributions from ${days[0].date} to ${days.at(-1).date}, ${max} on the busiest day</desc>
  <style>
    .title { font: 600 22px 'Segoe UI', Ubuntu, sans-serif; fill: ${C.title}; }
    .axis { font: 400 12px 'Segoe UI', Ubuntu, sans-serif; fill: ${C.text}; }
    .name { font: 400 13px 'Segoe UI', Ubuntu, sans-serif; fill: ${C.text}; }
  </style>
  <defs>
    <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${C.line}" stop-opacity="0.45"/>
      <stop offset="1" stop-color="${C.line}" stop-opacity="0.03"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" rx="6" fill="${C.bg}"/>
  <text x="${W / 2}" y="38" text-anchor="middle" class="title">${user}'s Contribution Graph</text>
  ${grid.join('\n  ')}
  <path d="${area}" fill="url(#fill)"/>
  <path d="${line}" fill="none" stroke="${C.line}" stroke-width="2.5" stroke-linejoin="round"/>
  ${dots.join('\n  ')}
  ${labels.join('\n  ')}
  <text x="${left + plotW / 2}" y="${H - 12}" text-anchor="middle" class="name">Days</text>
  <text transform="translate(20 ${top + plotH / 2}) rotate(-90)" text-anchor="middle" class="name">Contributions</text>
</svg>
`;
writeFileSync(out, svg);
console.log(`${out}: ${total} contributions in ${days.length} days, busiest ${max}`);
