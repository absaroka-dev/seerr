import { MediaType } from '@server/constants/media';
import type { getIntl } from '@server/i18n';
import { defineMessages } from '@server/i18n';
import { Notification } from '@server/lib/notifications';
import type { NotificationPayload } from '@server/lib/notifications/agents/agent';

const messages = defineMessages('notifications.agents.email.approval', {
  subjectPrefix: 'Approved',
  heading: 'Request approved',
  requestedBy: 'Requested by {name}',
  seasonsDetail:
    '{count, plural, one {Season {seasons}} other {Seasons {seasons}}}',
  movieApproved: 'This movie was approved.',
  movieAutoApproved: 'This movie was automatically approved.',
  seriesApproved: 'This series was approved.',
  seriesAutoApproved: 'This series was automatically approved.',
  seasonsApproved:
    '{count, plural, one {Season {seasons} was approved.} other {Seasons {seasons} were approved.}}',
  seasonsAutoApproved:
    '{count, plural, one {Season {seasons} was automatically approved.} other {Seasons {seasons} were automatically approved.}}',
  viewMovie: 'View movie',
  viewSeries: 'View series',
  viewRequest: 'View request',
});

type Intl = ReturnType<typeof getIntl>;

export interface ApprovalEmailView {
  subject: string;
  preheader: string;
  heading: string;
  title: string;
  detailLine?: string;
  requestedByLine: string;
  posterUrl?: string;
  actionUrl?: string;
  actionLabel?: string;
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

export const buildApprovalEmail = ({
  intl,
  type,
  payload,
  applicationUrl,
  applicationTitle,
  embedPoster,
}: {
  intl: Intl;
  type: Notification;
  payload: NotificationPayload;
  applicationUrl?: string;
  applicationTitle: string;
  embedPoster: boolean;
}): ApprovalEmailView => {
  const auto = type === Notification.MEDIA_AUTO_APPROVED;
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

  let preheader: string;
  if (isMovie) {
    preheader = intl.formatMessage(
      auto ? messages.movieAutoApproved : messages.movieApproved
    );
  } else if (seasons) {
    preheader = intl.formatMessage(
      auto ? messages.seasonsAutoApproved : messages.seasonsApproved,
      seasons
    );
  } else {
    preheader = intl.formatMessage(
      auto ? messages.seriesAutoApproved : messages.seriesApproved
    );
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

  const actionUrl = applicationUrl
    ? `${applicationUrl}/${payload.media?.mediaType}/${payload.media?.tmdbId}`
    : undefined;
  const actionLabel = actionUrl
    ? intl.formatMessage(
        isMovie
          ? messages.viewMovie
          : isSeries
            ? messages.viewSeries
            : messages.viewRequest
      )
    : undefined;

  const heading = intl.formatMessage(messages.heading);
  const subject = `${intl.formatMessage(messages.subjectPrefix)} · ${title}${
    year ? ` (${year})` : ''
  }`;

  const textBody = [
    applicationTitle,
    heading,
    [title, detailLine, requestedByLine].filter(Boolean).join('\n'),
    actionUrl ? `${actionLabel}: ${actionUrl}` : undefined,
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
    textBody,
  };
};
