/* K18: immutable profiles. Configure before a replay; reset before returning to defaults. */
var RP_CALIBRATION = (function () {
  'use strict';
  const day = 86400000;
  const defaults = Object.freeze({version:'k18.1', directorMinQuote:1, anchorMinQuote:1,
    absenceNoImpactMs:2*day, absenceSoftMs:7*day, absenceMonthMs:30*day});
  let current = defaults;
  function configure(patch) {
    const next = Object.assign({}, defaults, patch);
    if (!patch || typeof next.version !== 'string' || !next.version.trim() || next.version === defaults.version ||
        Object.keys(patch).some(k => !Object.hasOwnProperty.call(defaults,k)) ||
        Object.keys(defaults).some(k => k !== 'version' && (!Number.isSafeInteger(next[k]) || next[k]<1)) ||
        next.absenceNoImpactMs > next.absenceSoftMs || next.absenceSoftMs > next.absenceMonthMs)
      throw new Error('Invalid calibration profile');
    current = Object.freeze(next);
  }
  // Eligibility is not authorization. Independent human review cannot be inferred from stub responses.
  function gate(m, review, approved) {
    const rate = (v,min) => Number.isFinite(v) && v>=min && v<=1;
    const eligible = !!(m && m.version===current.version && rate(m.directorF1,.85) && rate(m.anchorF1,.85) &&
      rate(m.anchorFpr,0) && m.anchorFpr<=.05 && m.traceRate===1 && m.idempotencyViolations===0 &&
      m.offlineAdvances===0 && m.stageErrors===0 && m.unjustified===0 && m.bandErrors===0 &&
      review && review.location===1 && rate(review.support,.95) && rate(review.highFpr,0) && review.highFpr<.05 &&
      rate(review.agreement,0) && review.repeatAlerts===0);
    return {eligible,autoCard:eligible && approved===true,autoAdvance:eligible && approved===true};
  }
  return Object.freeze({defaults, get current(){return current;},configure,reset(){current=defaults;},gate});
})();
if(typeof module !== 'undefined' && module.exports) module.exports=RP_CALIBRATION;
