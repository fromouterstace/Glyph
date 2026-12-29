/** Detailed Discord cards shared by every operator notice and monitor. */
export type Severity = 'INFO' | 'AUTH' | 'LOW' | 'MEDIUM' | 'HIGH';
export type Field = [name: string, value: string];

const colors: Record<Severity, number> = {
  INFO: 0x5865f2,
  AUTH: 0x57f287,
  LOW: 0xfee75c,
  MEDIUM: 0xf0a020,
  HIGH: 0xed4245,
};
const DESCRIPTION_LIMIT = 3800;
const MESSAGE_LIMIT = 5;

/** Caller-controlled text shown as inline code, so it cannot format or link. */
export function quoted(value: string, limit = 160) {
  const text = value.replace(/[`\r\n]+/g, ' ').trim();
  return text ? `\`${text.slice(0, limit)}\`` : 'unavailable';
}

export function environmentFields(): Field[] {
  const production = process.env.NODE_ENV === 'production';
  const host =
    process.env.REPLIT_DOMAINS?.split(',')[0] ??
    process.env.REPLIT_DEV_DOMAIN ??
    'unavailable';
  return [
    ['Environment', production ? 'production' : 'development'],
    ['Host', host],
    [
      'Replit Account',
      process.env.REPL_OWNER ? `@${process.env.REPL_OWNER}` : 'unavailable',
    ],
  ];
}

function pages(lines: string[]) {
  const result = [''];
  for (const [index, line] of lines.entries()) {
    const text = line.slice(0, 900);
    if (result[result.length - 1].length + text.length > DESCRIPTION_LIMIT) {
      if (result.length === MESSAGE_LIMIT) {
        result[result.length - 1] += `\n…and ${lines.length - index} more`;
        break;
      }
      result.push('');
    }
    result[result.length - 1] += `${text}\n`;
  }
  return result;
}

export function discordReport(report: {
  monitor: string;
  channel: string;
  severity: Severity;
  title: string;
  lines: string[];
  fields: Field[];
}) {
  return pages(report.lines).map((description) => ({
    username: report.monitor,
    embeds: [
      {
        title: `[${report.severity}] ${report.title}`.slice(0, 250),
        description,
        color: colors[report.severity],
        fields: [...environmentFields(), ...report.fields].map(
          ([name, value]) => ({
            name,
            value: value.slice(0, 1000) || 'unavailable',
            inline: true,
          }),
        ),
        footer: { text: `${report.monitor} -> #${report.channel}` },
        timestamp: new Date().toISOString(),
      },
    ],
  }));
}
