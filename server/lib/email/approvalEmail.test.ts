import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import type { getIntl as GetIntl } from '@server/i18n';
import type { buildApprovalEmail as BuildApprovalEmail } from '@server/lib/email/approvalEmail';
import type { Notification as NotificationEnum } from '@server/lib/notifications';
import type { NotificationPayload } from '@server/lib/notifications/agents/agent';

const POSTER = 'https://image.tmdb.org/t/p/w600_and_h900_bestv2/poster.jpg';
const APP_URL = 'https://requests.example.test';

let configDirectory: string;
let build: typeof BuildApprovalEmail;
let getIntl: typeof GetIntl;
let Notification: typeof NotificationEnum;

before(async () => {
  configDirectory = await mkdtemp(join(tmpdir(), 'seerr-approval-email-'));
  process.env.CONFIG_DIRECTORY = configDirectory;
  const i18n = await import('@server/i18n');
  i18n.initI18n();
  getIntl = i18n.getIntl;
  build = (await import('@server/lib/email/approvalEmail')).buildApprovalEmail;
  Notification = (await import('@server/lib/notifications')).Notification;
});

after(async () => {
  await rm(configDirectory, { recursive: true, force: true });
});

const payloadFor = (
  overrides: {
    mediaType?: 'tv' | 'movie';
    seasons?: number[];
    is4k?: boolean;
    title?: string;
    year?: string;
    image?: string;
    requestedBy?: string;
  } = {}
): NotificationPayload => {
  const mediaType = overrides.mediaType ?? 'tv';
  const title = overrides.title ?? 'Am I the Asshole?';
  const year = 'year' in overrides ? overrides.year : '2025';

  return {
    subject: `${title}${year ? ` (${year})` : ''}`,
    mediaTitle: title,
    mediaYear: year,
    image: 'image' in overrides ? overrides.image : POSTER,
    notifySystem: true,
    notifyAdmin: false,
    media: { mediaType, tmdbId: 42 },
    request: {
      is4k: overrides.is4k ?? false,
      seasons: (overrides.seasons ?? (mediaType === 'tv' ? [1] : [])).map(
        (seasonNumber) => ({ seasonNumber })
      ),
      requestedBy: { displayName: overrides.requestedBy ?? 'da1995' },
    },
  } as unknown as NotificationPayload;
};

const view = (
  type: 'approved' | 'auto',
  payload: NotificationPayload,
  options: { applicationUrl?: string; embedPoster?: boolean } = {}
) =>
  build({
    intl: getIntl('en'),
    type:
      type === 'auto'
        ? Notification.MEDIA_AUTO_APPROVED
        : Notification.MEDIA_APPROVED,
    payload,
    applicationUrl:
      'applicationUrl' in options ? options.applicationUrl : APP_URL,
    applicationTitle: 'Noahflix',
    embedPoster: options.embedPoster ?? true,
  });

describe('approval email view', () => {
  it('describes an automatically approved single season', () => {
    const v = view('auto', payloadFor());

    assert.equal(v.subject, 'Approved · Am I the Asshole? (2025)');
    assert.equal(v.preheader, 'Season 1 was automatically approved.');
    assert.equal(v.heading, 'Request approved');
    assert.equal(v.detailLine, '2025 · Season 1');
    assert.equal(v.requestedByLine, 'Requested by da1995');
    assert.equal(v.actionLabel, 'View series');
    assert.equal(v.actionUrl, `${APP_URL}/tv/42`);
    assert.equal(v.posterUrl, POSTER);
  });

  it('uses the same layout and copy for a manual approval', () => {
    const v = view('approved', payloadFor());

    assert.equal(v.subject, 'Approved · Am I the Asshole? (2025)');
    assert.equal(v.preheader, 'Season 1 was approved.');
  });

  it('lists several seasons and collapses runs of three or more', () => {
    assert.equal(
      view('auto', payloadFor({ seasons: [1, 2] })).preheader,
      'Seasons 1 and 2 were automatically approved.'
    );
    assert.equal(
      view('approved', payloadFor({ seasons: [3, 1, 2, 5] })).preheader,
      'Seasons 1–3 and 5 were approved.'
    );
    assert.equal(
      view('approved', payloadFor({ seasons: [1, 2, 3] })).detailLine,
      '2025 · Seasons 1–3'
    );
  });

  it('handles movies with no seasons', () => {
    const auto = view(
      'auto',
      payloadFor({ mediaType: 'movie', title: 'Heat' })
    );
    const manual = view(
      'approved',
      payloadFor({ mediaType: 'movie', title: 'Heat' })
    );

    assert.equal(auto.preheader, 'This movie was automatically approved.');
    assert.equal(manual.preheader, 'This movie was approved.');
    assert.equal(auto.detailLine, '2025');
    assert.equal(auto.actionLabel, 'View movie');
    assert.equal(auto.actionUrl, `${APP_URL}/movie/42`);
  });

  it('omits the year when it is unavailable', () => {
    const v = view('auto', payloadFor({ year: undefined }));

    assert.equal(v.subject, 'Approved · Am I the Asshole?');
    assert.equal(v.detailLine, 'Season 1');
  });

  it('keeps a trailing (year) that is part of the title itself', () => {
    const v = view(
      'auto',
      payloadFor({ title: 'Blade Runner (2049)', year: undefined })
    );

    assert.equal(v.title, 'Blade Runner (2049)');
    assert.equal(v.subject, 'Approved · Blade Runner (2049)');
  });

  it('marks 4K requests', () => {
    assert.equal(
      view('auto', payloadFor({ is4k: true })).detailLine,
      '2025 · Season 1 · 4K'
    );
  });

  it('drops a poster URL that TMDB has no image for', () => {
    const missing = payloadFor({
      image: 'https://image.tmdb.org/t/p/w600_and_h900_bestv2null',
    });

    assert.equal(view('auto', missing).posterUrl, undefined);
    assert.equal(
      view('auto', payloadFor({ image: undefined })).posterUrl,
      undefined
    );
  });

  it('respects the embed poster setting', () => {
    assert.equal(
      view('auto', payloadFor(), { embedPoster: false }).posterUrl,
      undefined
    );
  });

  it('has no button when no application URL is configured', () => {
    const v = view('auto', payloadFor(), { applicationUrl: undefined });

    assert.equal(v.actionUrl, undefined);
    assert.equal(v.actionLabel, undefined);
  });

  it('builds the plain-text version in the same order as the layout', () => {
    assert.equal(
      view('auto', payloadFor()).textBody,
      [
        'Noahflix',
        'Request approved',
        'Am I the Asshole?\n2025 · Season 1\nRequested by da1995',
        `View series: ${APP_URL}/tv/42`,
      ].join('\n\n')
    );
  });
});

describe('approval email templates', () => {
  type Rendered = { subject: string; html: string; text: string };

  const render = async (locals: Record<string, unknown>): Promise<Rendered> => {
    const { default: Email } = await import('email-templates');
    const { join: joinPath } = await import('node:path');
    const email = new Email({
      message: { from: 'requests@example.test' },
      send: false,
      preview: false,
      transport: { jsonTransport: true },
    });

    return (await email.renderAll(
      joinPath(__dirname, '../../templates/email/media-request-approved'),
      locals
    )) as Rendered;
  };

  const localsFor = (
    payload: NotificationPayload,
    type: 'approved' | 'auto' = 'auto',
    options: { applicationUrl?: string } = {}
  ) => ({
    ...view(type, payload, options),
    applicationUrl:
      'applicationUrl' in options ? options.applicationUrl : APP_URL,
    applicationTitle: 'Noahflix',
    logoUrl: `${APP_URL}/logo_email.png`,
  });

  it('renders subject, preview text, card and a single button', async () => {
    const { subject, html, text } = await render(localsFor(payloadFor()));

    assert.equal(subject, 'Approved · Am I the Asshole? (2025)');
    assert.match(html, /Season 1 was automatically approved\./);
    assert.match(html, /Request approved/);
    assert.match(html, /Am I the Asshole\?/);
    assert.match(html, /2025 · Season 1/);
    assert.match(html, /Requested by da1995/);
    assert.match(html, /logo_email\.png/);
    assert.match(html, /src="https:\/\/image\.tmdb\.org\/[^"]+poster\.jpg"/);
    assert.equal((html.match(/View series/g) ?? []).length, 1);
    assert.equal(
      (html.match(/href="https:\/\/requests\.example\.test\/tv\/42"/g) ?? [])
        .length,
      1
    );
    assert.doesNotMatch(html, /Hi,/);
    assert.doesNotMatch(html, /GMT|\d\d:\d\d:\d\d/);

    assert.equal(
      text.trim(),
      [
        'Noahflix',
        'Request approved',
        'Am I the Asshole?\n2025 · Season 1\nRequested by da1995',
        `View series: ${APP_URL}/tv/42`,
      ].join('\n\n')
    );
  });

  it('escapes titles and usernames in the HTML but not in the text', async () => {
    const payload = payloadFor({
      title: '<b>Tom & Jerry</b>',
      requestedBy: 'a.b@example.test',
    });
    const { html, text } = await render(localsFor(payload));

    assert.doesNotMatch(html, /<b>Tom/);
    assert.match(html, /&lt;b&gt;Tom &amp; Jerry&lt;\/b&gt;/);
    assert.match(html, /a\.\ufeffb@\ufeffexample\.\ufefftest/);
    assert.match(text, /<b>Tom & Jerry<\/b>/);
  });

  it('renders without a poster, a button or a hidden image', async () => {
    const { html } = await render(
      localsFor(payloadFor({ image: undefined }), 'approved', {
        applicationUrl: undefined,
      })
    );

    assert.doesNotMatch(html, /image\.tmdb\.org/);
    assert.doesNotMatch(html, /View series/);
    assert.match(html, /Season 1 was approved\./);
  });
});
