import { MediaType } from '@server/constants/media';
import { MediaServerType } from '@server/constants/server';
import type { getIntl } from '@server/i18n';
import { defineMessages } from '@server/i18n';
import { Notification } from '@server/lib/notifications';
import type { NotificationPayload } from '@server/lib/notifications/agents/agent';

const messages = defineMessages('notifications.agents.email.status', {
  subjectApproved: 'Approved',
  subjectAvailable: 'Available',
  subjectDeclined: 'Declined',
  subjectPending: 'Pending approval',
  subjectAutoRequested: 'Requested',
  subjectFailed: 'Failed',
  headingApproved: 'Request approved',
  headingAvailable: 'Now available',
  headingDeclined: 'Request declined',
  headingPending: 'Request pending approval',
  headingAutoRequested: 'New request',
  headingFailed: 'Request failed',
  requestedBy: 'Requested by {name}',
  seasonsDetail:
    '{count, plural, one {Season {seasons}} other {Seasons {seasons}}}',
  movieApproved: 'This movie was approved.',
  movieAutoApproved: 'This movie was automatically approved.',
  movieAvailable: 'This movie is now available.',
  movieDeclined: 'This movie was declined.',
  seriesApproved: 'This series was approved.',
  seriesAutoApproved: 'This series was automatically approved.',
  seriesAvailable: 'This series is now available.',
  seriesDeclined: 'This series was declined.',
  moviePending: 'This movie is waiting for approval.',
  movieAutoRequested: 'This movie was requested automatically.',
  movieFailed: 'This movie could not be added to {service}.',
  seriesPending: 'This series is waiting for approval.',
  seriesAutoRequested: 'This series was requested automatically.',
  seriesFailed: 'This series could not be added to {service}.',
  seasonsApproved:
    '{count, plural, one {Season {seasons} was approved.} other {Seasons {seasons} were approved.}}',
  seasonsAutoApproved:
    '{count, plural, one {Season {seasons} was automatically approved.} other {Seasons {seasons} were automatically approved.}}',
  seasonsAvailable:
    '{count, plural, one {Season {seasons} is now available.} other {Seasons {seasons} are now available.}}',
  seasonsDeclined:
    '{count, plural, one {Season {seasons} was declined.} other {Seasons {seasons} were declined.}}',
  seasonsPending:
    '{count, plural, one {Season {seasons} is waiting for approval.} other {Seasons {seasons} are waiting for approval.}}',
  seasonsAutoRequested:
    '{count, plural, one {Season {seasons} was requested automatically.} other {Seasons {seasons} were requested automatically.}}',
  seasonsFailed:
    '{count, plural, one {Season {seasons} could not be added to {service}.} other {Seasons {seasons} could not be added to {service}.}}',
  viewMovie: 'View movie',
  viewSeries: 'View series',
  viewRequest: 'View request',
  watchOnPlex: 'Watch on Plex',
  watchNow: 'Watch now',
  footerMovie: 'You are receiving this because you requested this movie.',
  footerSeries: 'You are receiving this because you requested this series.',
  footerAdmin:
    'You are receiving this because you manage requests on {appName}.',
  notificationSettings: 'Notification settings',
});

type Intl = ReturnType<typeof getIntl>;
type Message = (typeof messages)[keyof typeof messages];

type StatusKind =
  | 'approved'
  | 'autoApproved'
  | 'available'
  | 'declined'
  | 'pending'
  | 'autoRequested'
  | 'failed';

// Sent to the people who manage requests rather than to the requester
const adminKinds: StatusKind[] = [
  'autoApproved',
  'pending',
  'autoRequested',
  'failed',
];

const kinds: Partial<Record<Notification, StatusKind>> = {
  [Notification.MEDIA_APPROVED]: 'approved',
  [Notification.MEDIA_AUTO_APPROVED]: 'autoApproved',
  [Notification.MEDIA_AVAILABLE]: 'available',
  [Notification.MEDIA_DECLINED]: 'declined',
  [Notification.MEDIA_PENDING]: 'pending',
  [Notification.MEDIA_AUTO_REQUESTED]: 'autoRequested',
  [Notification.MEDIA_FAILED]: 'failed',
};

const copy: Record<
  StatusKind,
  {
    subject: Message;
    heading: Message;
    movie: Message;
    series: Message;
    seasons: Message;
  }
> = {
  approved: {
    subject: messages.subjectApproved,
    heading: messages.headingApproved,
    movie: messages.movieApproved,
    series: messages.seriesApproved,
    seasons: messages.seasonsApproved,
  },
  autoApproved: {
    subject: messages.subjectApproved,
    heading: messages.headingApproved,
    movie: messages.movieAutoApproved,
    series: messages.seriesAutoApproved,
    seasons: messages.seasonsAutoApproved,
  },
  available: {
    subject: messages.subjectAvailable,
    heading: messages.headingAvailable,
    movie: messages.movieAvailable,
    series: messages.seriesAvailable,
    seasons: messages.seasonsAvailable,
  },
  declined: {
    subject: messages.subjectDeclined,
    heading: messages.headingDeclined,
    movie: messages.movieDeclined,
    series: messages.seriesDeclined,
    seasons: messages.seasonsDeclined,
  },
  pending: {
    subject: messages.subjectPending,
    heading: messages.headingPending,
    movie: messages.moviePending,
    series: messages.seriesPending,
    seasons: messages.seasonsPending,
  },
  autoRequested: {
    subject: messages.subjectAutoRequested,
    heading: messages.headingAutoRequested,
    movie: messages.movieAutoRequested,
    series: messages.seriesAutoRequested,
    seasons: messages.seasonsAutoRequested,
  },
  failed: {
    subject: messages.subjectFailed,
    heading: messages.headingFailed,
    movie: messages.movieFailed,
    series: messages.seriesFailed,
    seasons: messages.seasonsFailed,
  },
};

export const usesRequestStatusEmail = (type: Notification): boolean =>
  type in kinds;

export interface RequestStatusEmailView {
  subject: string;
  preheader: string;
  heading: string;
  title: string;
  detailLine?: string;
  requestedByLine: string;
  posterUrl?: string;
  actionUrl?: string;
  actionLabel?: string;
  synopsis?: string;
  footerContext: string;
  settingsUrl?: string;
  settingsLabel: string;
  textBody: string;
}

// Break up dots and @ so mail apps do not turn a username into a link
const breakAutolinks = (value: string): string =>
  value.replace(/\.|@/g, (x) => x + '\ufeff');

// 1, 2, 3 -> "1–3"; 1, 2 -> "1 and 2"; 1, 3, 4, 5, 7 -> "1, 3–5 and 7"
const formatSeasonNumbers = (intl: Intl, seasonNumbers: number[]): string => {
  const sorted = [...new Set(seasonNumbers)].sort((a, b) => a - b);
  const parts: string[] = [];

  for (let i = 0; i < sorted.length; ) {
    let end = i;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) {
      end++;
    }
    if (end - i >= 2) {
      parts.push(`${sorted[i]}–${sorted[end]}`);
    } else {
      for (let n = i; n <= end; n++) {
        parts.push(String(sorted[n]));
      }
    }
    i = end + 1;
  }

  return intl.formatList(parts, { type: 'conjunction', style: 'long' });
};

// TMDB poster URLs are built by appending poster_path, which leaves a URL
// ending in "null" (no slash, poster_path carries its own) when a title has
// no poster
const usablePosterUrl = (image?: string): string | undefined =>
  image && /^https?:\/\//.test(image) && !/(null|undefined)$/.test(image)
    ? image
    : undefined;

const SYNOPSIS_LENGTH = 240;

const shortSynopsis = (text?: string): string | undefined => {
  const clean = text?.replace(/\s+/g, ' ').trim();
  if (!clean) {
    return undefined;
  }
  if (clean.length <= SYNOPSIS_LENGTH) {
    return clean;
  }
  const cut = clean.slice(0, SYNOPSIS_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 120 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:!?-]+$/, '')}…`;
};

export const buildRequestStatusEmail = ({
  intl,
  type,
  payload,
  applicationUrl,
  applicationTitle,
  embedPoster,
  mediaServerType,
}: {
  intl: Intl;
  type: Notification;
  payload: NotificationPayload;
  applicationUrl?: string;
  applicationTitle: string;
  embedPoster: boolean;
  mediaServerType?: MediaServerType;
}): RequestStatusEmailView => {
  const kind = kinds[type];
  if (!kind) {
    throw new Error(`No request status email for notification type ${type}`);
  }
  const text = copy[kind];
  const isMovie = payload.media?.mediaType === MediaType.MOVIE;
  const isSeries = payload.media?.mediaType === MediaType.TV;

  const title = payload.mediaTitle ?? payload.subject;
  const year = payload.mediaYear;
  const seasonNumbers = isSeries
    ? (payload.request?.seasons ?? []).map((season) => season.seasonNumber)
    : [];
  const seasons = seasonNumbers.length
    ? {
        count: new Set(seasonNumbers).size,
        seasons: formatSeasonNumbers(intl, seasonNumbers),
      }
    : undefined;

  // Only the failed copy names the service
  const service = isMovie ? 'Radarr' : 'Sonarr';

  let preheader: string;
  if (isMovie) {
    preheader = intl.formatMessage(text.movie, { service });
  } else if (seasons) {
    preheader = intl.formatMessage(text.seasons, { ...seasons, service });
  } else {
    preheader = intl.formatMessage(text.series, { service });
  }

  const detailLine =
    [
      year,
      seasons && intl.formatMessage(messages.seasonsDetail, seasons),
      payload.request?.is4k ? '4K' : undefined,
    ]
      .filter(Boolean)
      .join(' · ') || undefined;

  const requestedByLine = intl.formatMessage(messages.requestedBy, {
    name: breakAutolinks(payload.request?.requestedBy.displayName ?? ''),
  });

  const pageUrl = applicationUrl
    ? `${applicationUrl}/${payload.media?.mediaType}/${payload.media?.tmdbId}`
    : undefined;
  const watchUrl =
    kind === 'available'
      ? payload.request?.is4k
        ? payload.media?.mediaUrl4k
        : payload.media?.mediaUrl
      : undefined;
  const actionUrl = watchUrl ?? pageUrl;
  const actionLabel = !actionUrl
    ? undefined
    : watchUrl
      ? intl.formatMessage(
          mediaServerType === MediaServerType.PLEX
            ? messages.watchOnPlex
            : messages.watchNow
        )
      : intl.formatMessage(
          isMovie
            ? messages.viewMovie
            : isSeries
              ? messages.viewSeries
              : messages.viewRequest
        );

  const synopsis = shortSynopsis(payload.message);
  const footerContext = intl.formatMessage(
    adminKinds.includes(kind)
      ? messages.footerAdmin
      : isMovie
        ? messages.footerMovie
        : messages.footerSeries,
    { appName: applicationTitle }
  );
  const settingsUrl = applicationUrl
    ? `${applicationUrl}/profile/settings/notifications/email`
    : undefined;
  const settingsLabel = intl.formatMessage(messages.notificationSettings);

  const heading = intl.formatMessage(text.heading);
  const subject = `${intl.formatMessage(text.subject)} · ${title}${
    year ? ` (${year})` : ''
  }`;

  const textBody = [
    applicationTitle,
    heading,
    [title, detailLine, requestedByLine].filter(Boolean).join('\n'),
    synopsis,
    actionUrl ? `${actionLabel}: ${actionUrl}` : undefined,
    [
      footerContext,
      settingsUrl ? `${settingsLabel}: ${settingsUrl}` : undefined,
    ]
      .filter(Boolean)
      .join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    subject,
    preheader,
    heading,
    title,
    detailLine,
    requestedByLine,
    posterUrl: embedPoster ? usablePosterUrl(payload.image) : undefined,
    actionUrl,
    actionLabel,
    synopsis,
    footerContext,
    settingsUrl,
    settingsLabel,
    textBody,
  };
};
