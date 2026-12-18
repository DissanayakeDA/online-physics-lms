import { BadRequestException } from '@nestjs/common';

const TEAMS_HOSTS = ['teams.microsoft.com', 'teams.cloud.microsoft'];

/**
 * Turns what an admin pastes (the "Video embed HTML" of a Teams town hall, or just
 * its URL) into an iframe src. Only the URL is kept, never the HTML, and only Teams
 * hosts are accepted, so this field cannot be used to frame or inject other content.
 */
export function parseTeamsEmbed(raw: string): string {
  const input = raw.trim();
  const src = input.startsWith('<')
    ? /<iframe\b[^>]*?\ssrc\s*=\s*(["'])(.*?)\1/is.exec(input)?.[2]
    : input;

  let url: URL;
  try {
    url = new URL((src ?? '').trim().replace(/&amp;/gi, '&'));
  } catch {
    throw new BadRequestException(
      'Invalid embed code. In Teams, open the town hall, choose Share event, and copy "Video embed HTML".',
    );
  }

  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !TEAMS_HOSTS.includes(url.hostname)
  ) {
    throw new BadRequestException(
      'The embed code must come from Microsoft Teams (https://teams.microsoft.com).',
    );
  }

  // Teams sends X-Frame-Options: SAMEORIGIN for these, so they would show a blank frame.
  if (/^\/(l|meet|dl)\//i.test(url.pathname)) {
    throw new BadRequestException(
      'This is a Teams join link, which cannot be embedded. Put it in the join link field, or use the embed code of a town hall.',
    );
  }

  return url.toString();
}
