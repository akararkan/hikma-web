/* =========================================================
   Reels "More" menu — the registry.

   One place says WHICH actions each menu offers and in what order; the menu component only draws what this returns.
   That makes two promises testable (tests/reelMenu.test.js):

     1. Every action the product asks for is in the viewer menu / the creator menu (the lists below are the checklist).
     2. A menu entry is only ever returned together with a handler that is a function — so there is never a button that
        does nothing. An action whose handler is missing (an older client wiring, a feature switched off) is simply not
        drawn; it can never appear as a dead row.

   `kind`:  'item'   a button that runs `run()`
            'choice' a row of options (speed, quality…) — `options: [[value, label], …]`, `run(value)`
   ========================================================= */

import { postActionText } from './postActionStrings.js'

/** The checklist, in menu order. Tests assert the builder offers exactly these (given the right reel). */
export const VIEWER_ACTION_IDS = [
  'copyLink', 'captions', 'speed', 'quality', 'autoScroll', 'translate', 'saveToCollection', 'pip', 'qr', 'download', 'remix',
  'details', 'whySeeing', 'notInterested', 'hideCreator', 'unfollow', 'muteCreator', 'block', 'report',
]
export const CREATOR_ACTION_IDS = [
  'edit', 'copyLink', 'captions', 'speed', 'quality', 'autoScroll', 'translate', 'saveToCollection', 'pip', 'qr', 'download',
  'details', 'insights', 'changeCover', 'whoCanComment', 'toggleLikeCounts', 'allowDownloads', 'allowRemix',
  'togglePin', 'toggleArchive', 'remove',
]

/**
 * @param {object} ctx { reel, isSelf, perms, s (playback state), a (handlers), T (label fn), speeds, fmtSpeed }
 * @returns {Array<{id, kind, icon?, label, danger?, hint?, pressed?, options?, value?, run}>}
 */
export function buildMoreMenu({ reel, isSelf, perms = {}, s = {}, a = {}, T, speeds = [], fmtSpeed = String }) {
  const out = []
  const item = (id, icon, label, run, extra = {}) => { if (typeof run === 'function') out.push({ id, kind: 'item', icon, label, run, ...extra }) }
  const choice = (id, label, value, options, run) => { if (typeof run === 'function') out.push({ id, kind: 'choice', label, value, options, run }) }

  /* Edit own post (docs/post-actions BRIEF 4.1): the owner's Edit is the FIRST row; Delete stays the LAST, behind a separator. */
  if (isSelf) item('edit', 'edit', postActionText('post.edit'), a.edit)
  item('copyLink', 'link', T('copyLink'), a.copyLink)
  if (s.hasCaptions) choice('captions', T('captions'), s.captions, [['auto', T('captionsOn')], ['off', T('captionsOff')]], a.setCaptions)
  choice('speed', T('speed'), s.speed, speeds.map(x => [x, fmtSpeed(x)]), a.setSpeed)
  choice('quality', T('quality'), s.quality, [['auto', T('qualityAuto')], ['saver', T('dataSaver')]], a.setQuality)
  choice('autoScroll', T('autoScroll'), s.autoScroll, [[false, T('captionsOff')], [true, T('captionsOn')]], a.setAutoScroll)
  if (reel?.body) item('translate', 'globe', s.translated ? T('showOriginal') : T('translate'), a.translate)
  item('saveToCollection', 'bookmark', T('saveToCollection'), a.saveToCollection)
  if (a.pipAvailable) item('pip', 'pip', a.pipOn ? T('pipExit') : T('pip'), a.pip, { pressed: a.pipOn, hint: 'P' })
  item('qr', 'qr', T('qrCode'), a.qr)
  if (perms.download) item('download', 'download', T('download'), a.download)
  if (perms.remix && !isSelf) item('remix', 'remix', T('remix'), a.remix)
  item('details', 'info', T('details'), a.details)

  if (!isSelf) {
    item('whySeeing', 'info', T('whySeeing'), a.whySeeing)
    const ni = typeof a.notInterested === 'function' ? a.notInterested : undefined
    item('notInterested', 'eyeoff', T('notInterested'), ni && (() => ni('REEL')))
    item('hideCreator', 'eyeoff', T('hideCreator'), ni && (() => ni('CREATOR')))
    if (['FOLLOWING', 'MUTUAL'].includes(a.followState)) item('unfollow', 'user', T('unfollow'), a.unfollow)
    item('muteCreator', 'mute', T('muteCreator'), a.muteCreator)
    item('block', 'block', T('block'), a.block, { danger: true })
    item('report', 'flag', T('report'), a.report, { danger: true })
  } else {
    item('insights', 'trending', T('insights'), a.insights)
    item('changeCover', 'image', T('changeCover'), a.changeCover)
    choice('whoCanComment', T('whoCanComment'), s.commentsMode,
      [['EVERYONE', T('everyone')], ['FOLLOWERS', T('followersOnly')], ['OFF', T('commentsOffOpt')]], a.setCommentsMode)
    item('toggleLikeCounts', 'heart', reel?.countsVisible?.likes === false ? T('showLikeCounts') : T('hideLikeCounts'), a.toggleLikeCounts)
    const dl = reel?.permissions?.download === true, rx = reel?.permissions?.remix === true
    choice('allowDownloads', T('allowDownloads'), dl, [[true, T('on')], [false, T('off')]], typeof a.toggleAllow === 'function' ? (v) => { if (v !== dl) a.toggleAllow('download') } : undefined)
    choice('allowRemix', T('allowRemix'), rx, [[true, T('on')], [false, T('off')]], typeof a.toggleAllow === 'function' ? (v) => { if (v !== rx) a.toggleAllow('remix') } : undefined)
    item('togglePin', 'pin', s.pinned ? T('unpinFromProfile') : T('pinToProfile'), a.togglePin)
    item('toggleArchive', 'archive', s.archived ? T('unarchive') : T('archive'), a.toggleArchive)
    item('remove', 'trash', T('deleteReel'), a.remove, { danger: true, separatorBefore: true })
  }
  return out
}

/** Items of the long-press menu (§6): Not interested, Save, Copy link, Speed, Clear display. */
export function buildQuickMenu({ reel, isSelf, s = {}, a = {}, T, speeds = [], fmtSpeed = String }) {
  const out = []
  const item = (id, icon, label, run, extra = {}) => { if (typeof run === 'function') out.push({ id, kind: 'item', icon, label, run, ...extra }) }
  if (!isSelf && typeof a.notInterested === 'function') item('notInterested', 'eyeoff', T('notInterested'), () => a.notInterested('REEL'))
  item('toggleSave', 'bookmark', reel?.saved ? T('unsaveShort') : T('saveShort'), a.toggleSave, { pressed: !!reel?.saved })
  item('copyLink', 'link', T('copyLink'), a.copyLink)
  if (typeof a.setSpeed === 'function') out.push({ id: 'speed', kind: 'choice', label: T('speed'), value: s.speed, options: speeds.map(x => [x, fmtSpeed(x)]), run: a.setSpeed })
  item('clearDisplay', 'eye', T('clearDisplay'), a.clearDisplay)
  return out
}

/** Ids a built menu offers (for tests and for the docs table). */
export const idsOf = (entries) => entries.map(e => e.id)

/** Entries that cannot do anything (should always be []). */
export const deadEntries = (entries) => entries.filter(e => typeof e.run !== 'function')
