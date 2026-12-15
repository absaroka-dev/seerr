import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { MediaServerType } from '@server/constants/server';
import type { getIntl as GetIntl } from '@server/i18n';
import type {
  buildRequestStatusEmail as BuildRequestStatusEmail,
  usesRequestStatusEmail as UsesRequestStatusEmail,
} from '@server/lib/email/requestStatusEmail';
import type { Notification as NotificationEnum } from '@server/lib/notifications';
import type { NotificationPayload } from '@server/lib/notifications/agents/agent';

const POSTER = 'https://image.tmdb.org/t/p/w600_and_h900_bestv2/poster.jpg';
const APP_URL = 'https://requests.example.test';

let configDirectory: string;
let build: typeof BuildRequestStatusEmail;
let usesStatus: typeof UsesRequestStatusEmail;
let getIntl: typeof GetIntl;
let Notification: typeof NotificationEnum;

before(async () => {
  configDirectory = await mkdtemp(join(tmpdir(), 'seerr-status-email-'));
  process.env.CONFIG_DIRECTORY = configDirectory;
  const i18n = await import('@server/i18n');
  i18n.initI18n();
  getIntl = i18n.getIntl;
  const status = await import('@server/lib/email/requestStatusEmail');
  build = status.buildRequestStatusEmail;
  usesStatus = status.usesRequestStatusEmail;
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
    message?: string;
    mediaUrl?: string;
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
    message: overrides.message,
    media: { mediaType, tmdbId: 42, mediaUrl: overrides.mediaUrl },
    request: {
      is4k: overrides.is4k ?? false,
      seasons: (overrides.seasons ?? (mediaType === 'tv' ? [1] : [])).map(
        (seasonNumber) => ({ seasonNumber })
      ),
      requestedBy: { displayName: overrides.requestedBy ?? 'da1995' },
    },
  } as unknown as NotificationPayload;
};

type Kind =
  | 'approved'
  | 'auto'
  | 'available'
  | 'declined'
  | 'pending'
  | 'autoRequested'
  | 'failed';

const notificationFor = (kind: Kind) =>
  ({
    approved: Notification.MEDIA_APPROVED,
    auto: Notification.MEDIA_AUTO_APPROVED,
    available: Notification.MEDIA_AVAILABLE,
    declined: Notification.MEDIA_DECLINED,
    pending: Notification.MEDIA_PENDING,
    autoRequested: Notification.MEDIA_AUTO_REQUESTED,
    failed: Notification.MEDIA_FAILED,
  })[kind];

const view = (
  type: Kind,
  payload: NotificationPayload,
  options: {
    applicationUrl?: string;
    embedPoster?: boolean;
    mediaServerType?: MediaServerType;
  } = {}
) =>
  build({
    intl: getIntl('en'),
    type: notificationFor(type),
    payload,
    applicationUrl:
      'applicationUrl' in options ? options.applicationUrl : APP_URL,
    applicationTitle: 'Noahflix',
    embedPoster: options.embedPoster ?? true,
    mediaServerType: options.mediaServerType,
  });

describe('request status email view', () => {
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

  it('describes available requests', () => {
    const series = view('available', payloadFor({ seasons: [1, 2] }));
    const movie = view('available', payloadFor({ mediaType: 'movie' }));

    assert.equal(series.subject, 'Available · Am I the Asshole? (2025)');
    assert.equal(series.heading, 'Now available');
    assert.equal(series.preheader, 'Seasons 1 and 2 are now available.');
    assert.equal(series.actionLabel, 'View series');
    assert.equal(movie.preheader, 'This movie is now available.');
    assert.equal(movie.actionLabel, 'View movie');
    assert.equal(
      view('available', payloadFor({ seasons: [4] })).preheader,
      'Season 4 is now available.'
    );
  });

  it('describes declined requests', () => {
    const series = view('declined', payloadFor({ seasons: [2] }));
    const movie = view('declined', payloadFor({ mediaType: 'movie' }));

    assert.equal(series.subject, 'Declined · Am I the Asshole? (2025)');
    assert.equal(series.heading, 'Request declined');
    assert.equal(series.preheader, 'Season 2 was declined.');
    assert.equal(series.actionUrl, `${APP_URL}/tv/42`);
    assert.equal(movie.preheader, 'This movie was declined.');
    assert.equal(
      view('declined', payloadFor({ seasons: [1, 2, 3] })).preheader,
      'Seasons 1–3 were declined.'
    );
  });

  it('describes pending, automatically submitted and failed requests', () => {
    const pending = view('pending', payloadFor({ seasons: [1, 2] }));
    const auto = view('autoRequested', payloadFor({ mediaType: 'movie' }));
    const failedMovie = view('failed', payloadFor({ mediaType: 'movie' }));
    const failedSeries = view('failed', payloadFor({ seasons: [3] }));

    assert.equal(
      pending.subject,
      'Pending approval · Am I the Asshole? (2025)'
    );
    assert.equal(pending.heading, 'Request pending approval');
    assert.equal(
      pending.preheader,
      'Seasons 1 and 2 are waiting for approval.'
    );
    assert.equal(auto.subject, 'Requested · Am I the Asshole? (2025)');
    assert.equal(auto.heading, 'New request');
    assert.equal(auto.preheader, 'This movie was requested automatically.');
    assert.equal(auto.actionUrl, `${APP_URL}/movie/42`);
    assert.equal(failedMovie.subject, 'Failed · Am I the Asshole? (2025)');
    assert.equal(failedMovie.heading, 'Request failed');
    assert.equal(
      failedMovie.preheader,
      'This movie could not be added to Radarr.'
    );
    assert.equal(
      failedSeries.preheader,
      'Season 3 could not be added to Sonarr.'
    );
    for (const v of [pending, auto, failedMovie]) {
      assert.equal(
        v.footerContext,
        'You are receiving this because you manage requests on Noahflix.'
      );
    }
  });

  it('uses the status layout for every request email but not issues or tests', () => {
    const used = [
      Notification.MEDIA_APPROVED,
      Notification.MEDIA_AUTO_APPROVED,
      Notification.MEDIA_AVAILABLE,
      Notification.MEDIA_DECLINED,
      Notification.MEDIA_PENDING,
      Notification.MEDIA_AUTO_REQUESTED,
      Notification.MEDIA_FAILED,
    ];
    const notUsed = [
      Notification.ISSUE_CREATED,
      Notification.ISSUE_COMMENT,
      Notification.TEST_NOTIFICATION,
    ];

    for (const type of used) assert.equal(usesStatus(type), true);
    for (const type of notUsed) assert.equal(usesStatus(type), false);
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
      view('auto', payloadFor({ message: 'A short plot.' })).textBody,
      [
        'Noahflix',
        'Request approved',
        'Am I the Asshole?\n2025 · Season 1\nRequested by da1995',
        'A short plot.',
        `View series: ${APP_URL}/tv/42`,
        [
          'You are receiving this because you manage requests on Noahflix.',
          `Notification settings: ${APP_URL}/profile/settings/notifications/email`,
        ].join('\n'),
      ].join('\n\n')
    );
  });

  it('shortens the synopsis at a word boundary and drops it when empty', () => {
    const long = `${'plot '.repeat(80)}end`;
    const v = view('approved', payloadFor({ message: long }));

    assert.ok(v.synopsis && v.synopsis.length <= 241);
    assert.match(v.synopsis!, /plot…$/);
    assert.equal(
      view('approved', payloadFor({ message: '  Two\n lines  here ' }))
        .synopsis,
      'Two lines here'
    );
    assert.equal(
      view('approved', payloadFor({ message: '   ' })).synopsis,
      undefined
    );
    assert.equal(view('approved', payloadFor()).synopsis, undefined);
  });

  it('explains why the email was sent', () => {
    assert.equal(
      view('available', payloadFor({ mediaType: 'movie' })).footerContext,
      'You are receiving this because you requested this movie.'
    );
    assert.equal(
      view('declined', payloadFor()).footerContext,
      'You are receiving this because you requested this series.'
    );
    assert.equal(
      view('auto', payloadFor()).footerContext,
      'You are receiving this because you manage requests on Noahflix.'
    );
    assert.equal(
      view('approved', payloadFor()).settingsUrl,
      `${APP_URL}/profile/settings/notifications/email`
    );
    assert.equal(
      view('approved', payloadFor(), { applicationUrl: undefined }).settingsUrl,
      undefined
    );
  });

  it('links available emails straight to the media server when it can', () => {
    const plexUrl =
      'https://plex.example.test#!/server/abc/details?key=%2Flibrary%2Fmetadata%2F7';
    const withUrl = payloadFor({ mediaType: 'movie', mediaUrl: plexUrl });

    const plex = view('available', withUrl, {
      mediaServerType: MediaServerType.PLEX,
    });
    assert.equal(plex.actionUrl, plexUrl);
    assert.equal(plex.actionLabel, 'Watch on Plex');

    const other = view('available', withUrl, {
      mediaServerType: MediaServerType.JELLYFIN,
    });
    assert.equal(other.actionUrl, plexUrl);
    assert.equal(other.actionLabel, 'Watch now');

    // no media server link yet: fall back to the request page
    const fallback = view('available', payloadFor({ mediaType: 'movie' }), {
      mediaServerType: MediaServerType.PLEX,
    });
    assert.equal(fallback.actionUrl, `${APP_URL}/movie/42`);
    assert.equal(fallback.actionLabel, 'View movie');

    // other kinds keep pointing at the request page
    for (const kind of ['approved', 'auto', 'declined'] as const) {
      const v = view(kind, withUrl, { mediaServerType: MediaServerType.PLEX });
      assert.equal(v.actionUrl, `${APP_URL}/movie/42`);
      assert.equal(v.actionLabel, 'View movie');
    }

    // available works even with no application URL when the media link exists
    const noApp = view('available', withUrl, {
      applicationUrl: undefined,
      mediaServerType: MediaServerType.PLEX,
    });
    assert.equal(noApp.actionUrl, plexUrl);
  });
});

describe('request status email templates', () => {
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
      joinPath(__dirname, '../../templates/email/media-request-status'),
      locals
    )) as Rendered;
  };

  const localsFor = (
    payload: NotificationPayload,
    type: Kind = 'auto',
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
      2,
      'the poster and the button link to the same page'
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
        [
          'You are receiving this because you manage requests on Noahflix.',
          `Notification settings: ${APP_URL}/profile/settings/notifications/email`,
        ].join('\n'),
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

  it('renders the synopsis, footer, larger logo and minimum height', async () => {
    const { html } = await render(
      localsFor(payloadFor({ message: 'A quiet town hides a loud secret.' }))
    );

    assert.match(html, /A quiet town hides a loud secret\./);
    assert.match(
      html,
      /You are receiving this because you manage requests on Noahflix\./
    );
    assert.match(
      html,
      /href="https:\/\/requests\.example\.test\/profile\/settings\/notifications\/email"/
    );
    assert.match(html, /Notification settings/);
    assert.match(html, /width="210"/);
    assert.match(html, /min-height:\s*900px/);
    assert.match(html, /width="200" height="300"/);
  });

  it('renders available and declined emails with their own heading', async () => {
    const available = await render(
      localsFor(payloadFor({ mediaType: 'movie' }), 'available')
    );
    const declined = await render(localsFor(payloadFor(), 'declined'));

    assert.equal(available.subject, 'Available · Am I the Asshole? (2025)');
    assert.match(available.html, /Now available/);
    assert.match(available.html, /This movie is now available\./);
    assert.match(available.text, /^Noahflix\n\nNow available\n\n/);
    assert.equal(declined.subject, 'Declined · Am I the Asshole? (2025)');
    assert.match(declined.html, /Request declined/);
    assert.match(declined.html, /Season 1 was declined\./);
    assert.doesNotMatch(declined.html, /Request approved/);
  });

  it('renders the automatically submitted email with a large linked poster', async () => {
    const { subject, html, text } = await render(
      localsFor(
        payloadFor({ mediaType: 'movie', title: 'Bad Day', year: '2026' }),
        'autoRequested'
      )
    );

    assert.equal(subject, 'Requested · Bad Day (2026)');
    assert.match(html, /New request/);
    assert.match(html, /This movie was requested automatically\./);
    assert.match(
      html,
      /<a href="https:\/\/requests\.example\.test\/movie\/42"[^>]*><img src="https:\/\/image\.tmdb\.org\/[^"]+poster\.jpg" alt="Bad Day" width="200" height="300"/
    );
    assert.doesNotMatch(html, /Hi,|automatically submitted|GMT/);
    assert.match(
      text,
      /^Noahflix\n\nNew request\n\nBad Day\n2026\nRequested by da1995/
    );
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
