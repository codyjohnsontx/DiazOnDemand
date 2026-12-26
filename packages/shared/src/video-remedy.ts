import { AccessLevel, VideoProvider } from './enums.js';
import {
  isStoredIdentifierAbsent,
  LessonVideoState,
  resolveLessonVideoState,
} from './video-source.js';

/**
 * What to tell staff about a lesson's video, and the only place that decides it.
 * The admin pages, the Mux webhook refusals and the upload refusal all read here.
 *
 * Every remedy has three parts, in this order:
 *
 * - `rule`: what is true of this lesson, whatever the operator does next.
 * - `shortcut`: a cheaper way out that only works in some cases, so it always
 *   carries its condition. Null when it is known not to work.
 * - `fallback`: one instruction with no condition, which works in every state
 *   that reaches it.
 *
 * What holds that together: the tables below are `Record`s over closed sets, so a
 * new access level, provider, playback policy or video state does not compile
 * until it has an answer, and `fallback` cannot be left out. Types cannot say that
 * an instruction is one the product accepts. `video-remedy.test.ts` walks every
 * combination, and `apps/api/src/tests/video-remedy.test.ts` runs redelivery and a
 * new upload through the webhook and the upload route that carry them out.
 */
export type VideoRemedy = { rule: string; shortcut: string | null; fallback: string };

/**
 * The playback policies an asset carries. The lesson row never records them, so a
 * remedy built from a row alone is UNKNOWN; only the webhook sees the asset.
 * PUBLIC means any public playback id, a signed one beside it included, because
 * the public one is usable either way.
 */
export type MuxAssetPolicy = 'UNKNOWN' | 'PUBLIC' | 'SIGNED_ONLY' | 'NONE';

type LessonVideoRow = Parameters<typeof resolveLessonVideoState>[0] & {
  accessLevel: `${AccessLevel}`;
};

type RemedyState = {
  accessLevel: `${AccessLevel}`;
  assetIdStored: boolean;
  policy: MuxAssetPolicy;
};

function remedyState(lesson: LessonVideoRow): RemedyState {
  return {
    accessLevel: lesson.accessLevel,
    assetIdStored: !isStoredIdentifierAbsent(lesson.muxAssetId),
    policy: 'UNKNOWN',
  };
}

/**
 * The asset each access level needs. `refuses` is the acceptance rule itself, read
 * by `syncMuxAsset` through `muxAssetRefusal`: what is wrong with an asset of each
 * policy, or null when it is accepted. A public playback id is refused on PAID even
 * beside a signed one, because nothing stops a caller using the public one.
 */
const REQUIRED_ASSET: Record<
  `${AccessLevel}`,
  {
    rule: string;
    condition: string;
    policy: string;
    refuses: Record<MuxAssetPolicy, string | null>;
  }
> = {
  PAID: {
    rule: 'A premium lesson needs a signed-only asset, and an asset carrying a public playback ID is refused.',
    condition: 'is Ready in Mux and signed-only',
    policy: 'a signed-only playback policy',
    refuses: {
      UNKNOWN: null,
      PUBLIC: 'has a public playback id',
      SIGNED_ONLY: null,
      NONE: 'has no signed playback id',
    },
  },
  FREE: {
    rule:
      'A free lesson is served over a plain, unsigned stream.mux.com url, so it needs an asset ' +
      'carrying a public playback ID, and an asset without one is refused.',
    condition: 'is Ready in Mux with a public playback ID',
    policy: 'a public playback policy',
    refuses: {
      UNKNOWN: null,
      PUBLIC: null,
      SIGNED_ONLY: 'has no public playback id',
      NONE: 'has no public playback id',
    },
  },
};

/**
 * The fallback is an upload from the lesson editor, not a new asset made in Mux:
 * the API picks the policy from the access level, and the upload binds itself to
 * the lesson, so it needs neither the old asset nor its ID.
 */
function assetRemedy({ accessLevel, assetIdStored, policy }: RemedyState): VideoRemedy {
  const required = REQUIRED_ASSET[accessLevel];
  const shortcut = assetIdStored
    ? `Redeliver video.asset.ready from the Mux dashboard first if the stored asset ${required.condition}.`
    : `If you still have the asset and it ${required.condition}, set Video source to Mux playback, ` +
      'paste its asset ID and save, then redeliver video.asset.ready from the Mux dashboard.';

  return {
    rule: required.rule,
    shortcut: required.refuses[policy] === null ? shortcut : null,
    fallback: `Upload the video again in the lesson editor, which creates an asset with ${required.policy}.`,
  };
}

const UPLOAD_FROM_NO_SOURCE =
  'Set Video source to No video source in the lesson editor and save, then ' +
  'upload the video there. Members see the lesson as not filmed until the new video is ready.';

/**
 * The fallback goes through No video source, because the editor refuses to save a
 * Mux lesson holding neither Mux identifier, and a YouTube lesson often has none.
 */
function leaveYouTubeRemedy({ accessLevel, assetIdStored }: RemedyState): VideoRemedy {
  return {
    rule: 'This lesson uses a YouTube video, which has to be removed before it can take a Mux one.',
    shortcut: assetIdStored
      ? `If the stored Mux asset ${REQUIRED_ASSET[accessLevel].condition}, set Video source to Mux ` +
        'playback and save, then redeliver video.asset.ready from the Mux dashboard.'
      : null,
    fallback: UPLOAD_FROM_NO_SOURCE,
  };
}

/** A YouTube lesson has no upload control; saving it is what drops the Mux upload. */
function dropMuxUploadRemedy(): VideoRemedy {
  return {
    rule: 'This lesson uses a YouTube video, so the Mux upload does not affect it.',
    shortcut: null,
    fallback: 'Save the lesson in the lesson editor to clear this message.',
  };
}

type LessonProvider = Exclude<VideoProvider, VideoProvider.NONE>;

const REMEDIES: Record<
  LessonVideoState,
  Record<LessonProvider, (state: RemedyState) => VideoRemedy>
> = {
  [LessonVideoState.NONE]: { MUX: assetRemedy, YOUTUBE: leaveYouTubeRemedy },
  [LessonVideoState.PROCESSING]: { MUX: assetRemedy, YOUTUBE: leaveYouTubeRemedy },
  [LessonVideoState.READY]: { MUX: assetRemedy, YOUTUBE: leaveYouTubeRemedy },
  [LessonVideoState.UPLOADING]: {
    MUX: () => ({
      rule: 'Mux is waiting for the file.',
      shortcut:
        'If the file is still being sent and the access level has not changed since the upload ' +
        'started, leave that page open until it finishes.',
      fallback:
        'Choose the file again in the lesson editor to start over; the earlier upload link expires on its own.',
    }),
    YOUTUBE: dropMuxUploadRemedy,
  },
  [LessonVideoState.FAILED]: {
    MUX: () => ({
      rule: 'A failed upload cannot be resumed.',
      shortcut: null,
      fallback:
        'Choose the file again in the lesson editor to retry; a new upload clears this message.',
    }),
    YOUTUBE: dropMuxUploadRemedy,
  },
};

/**
 * The remedy for a lesson as stored. A stored YouTube id decides the provider, by
 * the same test `syncMuxAsset` refuses on, so the two cannot disagree on a row.
 */
export function videoRemedy(lesson: LessonVideoRow): VideoRemedy {
  const provider = isStoredIdentifierAbsent(lesson.youtubeVideoId)
    ? VideoProvider.MUX
    : VideoProvider.YOUTUBE;

  return REMEDIES[resolveLessonVideoState(lesson).state][provider](remedyState(lesson));
}

/** For a YouTube lesson that was offered a Mux video, whatever upload it also records. */
export function youTubeToMuxRemedy(lesson: LessonVideoRow): VideoRemedy {
  return leaveYouTubeRemedy(remedyState(lesson));
}

/** Why the webhook refuses an asset it has just looked at, or null when it is accepted. */
export function muxAssetRefusal(
  accessLevel: `${AccessLevel}`,
  policy: Exclude<MuxAssetPolicy, 'UNKNOWN'>,
): { problem: string; remedy: VideoRemedy } | null {
  const problem = REQUIRED_ASSET[accessLevel].refuses[policy];

  return problem === null
    ? null
    : { problem, remedy: assetRemedy({ accessLevel, assetIdStored: true, policy }) };
}

/** Joined with "Or", so a fallback after a shortcut reads as an alternative, not a second step. */
export function formatVideoRemedy({ rule, shortcut, fallback }: VideoRemedy): string {
  return shortcut === null
    ? `${rule} ${fallback}`
    : `${rule} ${shortcut} Or ${fallback.charAt(0).toLowerCase()}${fallback.slice(1)}`;
}

/** What staff need to know before saving a lesson as premium, by what it plays now. */
export const PREMIUM_WARNINGS = {
  // What forces the clear is stated flatly, because it holds either way. That a
  // stranger can watch the video takes two more things, a public-policy asset and
  // a lesson published while it was free, so those stay conditions.
  [VideoProvider.MUX]: {
    rule:
      `Saving will clear the Mux playback ID. ${REQUIRED_ASSET.PAID.rule} Nothing on the lesson ` +
      'records which policy this asset carries, so the ID is cleared rather than kept. If the asset ' +
      'is public-policy, that ID plays for anyone holding it - and if this lesson was ever published ' +
      'while it was free, everyone who browsed the catalogue holds it and it cannot be recalled.',
    shortcut: null,
    fallback: 'The steps to get the video back appear once the lesson is saved.',
  },
  [VideoProvider.YOUTUBE]: {
    rule:
      "Premium does not protect a YouTube video. This ID is the video's permanent address and " +
      'premium playback embeds that same public ID. If this lesson was ever published while it was ' +
      'free, everyone who browsed the catalogue holds this ID and it cannot be recalled.',
    shortcut: null,
    fallback: 'Only YouTube Studio can restrict the video.',
  },
  [VideoProvider.NONE]: null,
} satisfies Record<VideoProvider, VideoRemedy | null>;

/**
 * After a save that cleared the playback id. The reason was given before it, in
 * `PREMIUM_WARNINGS`. Every state but NONE shows its remedy as the note under the
 * editor's Lesson video heading, so the status points there instead of repeating it.
 */
export function premiumClearStatus(saved: LessonVideoRow): string {
  const reset = isStoredIdentifierAbsent(saved.muxAssetId)
    ? ' Video source was reset to No video source, because the lesson had no Mux asset ID to keep.'
    : '';
  const next =
    resolveLessonVideoState(saved).state === LessonVideoState.NONE
      ? formatVideoRemedy(videoRemedy(saved))
      : 'The steps to get the video back are under Lesson video.';

  return `Lesson saved as premium, and the Mux playback ID was cleared.${reset} ${next}`;
}

/** For a lesson that is not a YouTube lesson while the form's unsaved Video source says YouTube. */
export const UNSAVED_YOUTUBE_REMEDY: VideoRemedy = {
  rule: 'The upload control is hidden while Video source is set to YouTube.',
  shortcut: null,
  fallback: 'Set Video source to Mux playback to bring it back; no save is needed.',
};

/** For a save the editor refuses: Video source is Mux and the form holds neither Mux identifier. */
export function missingMuxIdentifierRemedy(accessLevel: `${AccessLevel}`): VideoRemedy {
  return {
    rule: 'A lesson using Mux playback needs a Mux asset ID or playback ID before it can be saved.',
    shortcut: assetRemedy({ accessLevel, assetIdStored: false, policy: 'UNKNOWN' }).shortcut,
    fallback: UPLOAD_FROM_NO_SOURCE,
  };
}

/**
 * For an upload withheld because the form's access level is not the saved one. A
 * form missing its Mux identifiers cannot be saved as it stands, so it goes through
 * No video source instead.
 */
export function unsavedAccessLevelRemedy(missingMuxIdentifier: boolean): VideoRemedy {
  return {
    rule: 'The upload takes its playback policy from the saved access level, not the one selected here.',
    shortcut: null,
    fallback: missingMuxIdentifier
      ? UPLOAD_FROM_NO_SOURCE
      : 'Save the lesson first, then upload the video.',
  };
}

/**
 * For an editor that has stopped polling. It is shown above the lesson's own remedy,
 * so UPLOADING points there. Reloading would abort a file this page is still sending.
 */
export const POLLING_EXPIRED_REMEDIES: Record<
  LessonVideoState.UPLOADING | LessonVideoState.PROCESSING,
  VideoRemedy
> = {
  [LessonVideoState.UPLOADING]: {
    rule: 'This page has stopped checking whether Mux has received the file.',
    shortcut: 'If the file is still being sent, reload the page once it has finished.',
    fallback: 'Follow the steps below to start the upload over.',
  },
  [LessonVideoState.PROCESSING]: {
    rule: 'This page has stopped checking whether Mux has sent the playback ID.',
    shortcut: null,
    fallback: 'Reload the page to check again.',
  },
};
