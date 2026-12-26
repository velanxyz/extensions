(() => {
  const playerSelector = '#movie_player';
  const resolutionPattern = /^\s*(\d{3,4})p/i;
  let currentVideoId = null;
  let qualityChosen = false;

  function syncVideo() {
    const videoId = location.pathname === '/watch'
      ? new URLSearchParams(location.search).get('v')
      : null;

    if (videoId !== currentVideoId) {
      currentVideoId = videoId;
      qualityChosen = false;
    }

    return videoId;
  }

  function applyMaxQuality() {
    const videoId = syncVideo();
    if (!videoId || qualityChosen) return;

    const player = document.querySelector(playerSelector);
    if (!player || player.classList.contains('ad-showing')) return;
    if (typeof player.setPlaybackQualityRange !== 'function') return;

    const video = player.querySelector('video.html5-main-video');
    if (!video || video.readyState < HTMLMediaElement.HAVE_METADATA) return;

    const videoData = player.getVideoData?.();
    const details = player.getPlayerResponse?.()?.videoDetails;
    if (videoData?.video_id !== videoId || details?.videoId !== videoId) return;
    if (videoData.isLive || details.isLive || player.classList.contains('ytp-live')) return;

    const qualities = player.getAvailableQualityData?.();
    if (!Array.isArray(qualities)) return;

    let bestQuality;
    let bestResolution = 0;
    for (const option of qualities) {
      const resolution = Number(resolutionPattern.exec(option?.qualityLabel)?.[1]);
      if (option?.isPlayable && option.quality && resolution > bestResolution) {
        bestQuality = option.quality;
        bestResolution = resolution;
      }
    }

    if (!bestQuality) return;
    qualityChosen = true;
    player.setPlaybackQualityRange(bestQuality, bestQuality);
  }

  function onPlayerMedia(event) {
    if (event.target.matches?.(playerSelector + ' video.html5-main-video')) {
      applyMaxQuality();
    }
  }

  function onMenuSelection(event) {
    if (!event.isTrusted) return;
    if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return;

    const item = event.target.closest?.(playerSelector + ' .ytp-menuitem[role="menuitemradio"]');
    if (!item) return;

    const options = item.parentElement.querySelectorAll('.ytp-menuitem-label');
    if ([...options].some(label => resolutionPattern.test(label.textContent)) && syncVideo()) {
      qualityChosen = true;
    }
  }

  window.addEventListener('click', onMenuSelection, true);
  window.addEventListener('keydown', onMenuSelection, true);
  document.addEventListener('yt-navigate-finish', applyMaxQuality);
  document.addEventListener('loadedmetadata', onPlayerMedia, true);
  document.addEventListener('playing', onPlayerMedia, true);
})();
