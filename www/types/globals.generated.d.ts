/* 自动生成，勿手改：node tools/gen_tsc_globals.js
 * 来源：window.X = … / globalThis.X = … / IIFE 根别名 root.X = … 的赋值，与 UMD 尾巴 module.exports = X。
 * 类型来源：typeof import("<文件>") 复用模块导出推断；其余为右值类型打印（不能写 typeof window.X，会自引用）；
 * 无类型 = any（名字可解析但不检查，多半是右值类型落不到文字，已由自校验退回）。
 * 手写的环境注入/幻影全局见 www/types/ambient.d.ts。内容只随源码变化。 */
declare var __aiLogHook: (rec: any) => boolean; // ../rp/ailog.js → __aiLogHook
declare var __apiFetch: (url: any, opts: any) => Promise<any>; // ../rp/netfetch.js → __apiFetch
declare var __apiHdr: (base: any) => { "x-opencode-session": string; } | { "x-opencode-session"?: undefined; }; // ../rp/apihdr.js → __apiHdr
declare var __asrEvent: (raw: any) => void; // ../js/app_tts.js → __asrEvent
declare var __asrLastEmotion: string; // ../js/app_tts.js → __asrLastEmotion
declare var __asrMO: MutationObserver; // ../js/app_tts.js → __asrMO
declare var __autoGroup: { on: false; left: number; }; // ../js/app_group.js → __autoGroup
declare var __barSamplerId: number; // ../js/app_picker.js → __barSamplerId
declare var __barSamplerOn: boolean; // ../js/app_picker.js → __barSamplerOn
declare var __barSamplerStop: () => void; // ../js/app_picker.js → __barSamplerStop
declare var __barsArmed: () => boolean; // ../js/app_picker.js → __barsArmed
declare var __barsLastMoveAt: () => number; // ../js/app_picker.js → __barsLastMoveAt
declare var __barsRevealTs: number; // ../js/app_msgmenu.js → __barsRevealTs
declare var __barsVisible: boolean; // ../js/app_picker.js → __barsVisible
declare var __BG_FROM_UPLOAD__: boolean; // ../js/app_chat_core.js → __BG_FROM_UPLOAD__
declare var __bgmUserEpoch: any; // ../js/app_bgm.js → __bgmUserEpoch
declare var __bodyRerollBusy: boolean; // ../app.js → __bodyRerollBusy
declare var __cgArtWriteChain: any; // ../js/app_prefs.js → __cgArtWriteChain
declare var __chapterBack: any; // ../js/app_chapter.js → __chapterBack
declare var __chatbarRO: null; // ../js/app_picker.js → __chatbarRO
declare var __chatEnterResetBars: () => void; // ../js/app_picker.js → __chatEnterResetBars
declare var __chatEnterT: number; // ../js/app_chat_core.js → __chatEnterT
declare var __chatSendMeta: { eventId: string; }; // ../js/app_plotline.js → __chatSendMeta
declare var __ctxLoreTimer: number; // ../js/app_chat_hud.js → __ctxLoreTimer
declare var __forceBottomUntil: number; // ../js/app_picker.js → __forceBottomUntil
declare var __freshImgs: any; // ../js/app_ui.js → __freshImgs
declare var __fspkCoverUrl; // __fspkCoverUrl (../js/fspk_preview.js)
declare var __fspkPlotlineWrapped; // __fspkPlotlineWrapped (../js/fspk_seal.js)
declare var __fspkPreviewMount; // __fspkPreviewMount (../js/fspk_preview.js)
declare var __fsTheaterBusy; // __fsTheaterBusy (../js/app_theater_light.js)
declare var __fsTheaterReply; // __fsTheaterReply (../js/app_theater_light.js)
declare var __galleryArtRaw: any; // ../js/app_gallery.js → __galleryArtRaw
declare var __galleryZoom: any; // ../js/app_gallery.js → __galleryZoom
declare var __greetCtx: null; // ../js/app_chat_core.js → __greetCtx
declare var __greetSeq: any; // ../js/app_chat_core.js → __greetSeq
declare var __hbInFlight: {}; // ../js/app_chat_settings.js → __hbInFlight
declare var __hostAutoPick: null; // ../js/app_group.js → __hostAutoPick
declare var __hostAutoState: { left: number; }; // ../js/app_plotline.js → __hostAutoState
declare var __IMG_SEED__: null; // ../rp/img_seed.js → __IMG_SEED__
declare var __immActive: boolean; // ../js/app_picker.js → __immActive
declare var __immHintActive: () => boolean; // ../js/app_picker.js → __immHintActive
declare var __immKeysBound: boolean; // ../js/app_picker.js → __immKeysBound
declare var __immPad: { measure: (els: any) => { top: number; bottom: number; }; apply: (log: any, top: any, bottom: any) => void; clear: (log: any) => void; flowHeight: (el: any) => any; slot: (el: any) => "top" | "bottom"; }; // ../js/app_picker.js → __immPad
declare var __immRestoringUntil: number; // ../js/app_picker.js → __immRestoringUntil
declare var __immTapInMsg: (t: any) => boolean; // ../js/app_picker.js → __immTapInMsg
declare var __immTapInteractive: (t: any) => boolean; // ../js/app_picker.js → __immTapInteractive
declare var __importFlowGrants: {}; // ../app.js → __importFlowGrants
declare var __isGoEndpoint: (base: any) => boolean; // ../rp/apihdr.js → __isGoEndpoint
declare var __isStreaming: () => boolean; // ../js/app_plotline.js → __isStreaming
declare var __LAST_PROMPT__: { stats: any; hasWorldsim: boolean; hasDirector: boolean; memPools: any; assembly: any; }; // ../js/app_chat_settings.js → __LAST_PROMPT__
declare var __lastPortrait: { text: string; hits: any[]; banned: any[]; }; // ../rp/chat.js → __lastPortrait
declare var __meFreshNav: boolean; // ../app.js → __meFreshNav
declare var __ndFetchChunk: (id: any, b64: any) => void; // ../rp/netfetch.js → __ndFetchChunk
declare var __ndFetchDone: (id: any) => void; // ../rp/netfetch.js → __ndFetchDone
declare var __ndFetchError: (id: any, msg: any) => void; // ../rp/netfetch.js → __ndFetchError
declare var __ndFetchHead: (id: any, status: any) => void; // ../rp/netfetch.js → __ndFetchHead
declare var __onAppResumed: () => void; // ../js/app_chat_settings.js → __onAppResumed
declare var __onBackPressed: () => boolean; // ../js/app_core.js → __onBackPressed
declare var __onEmotionChange: (key: any) => void; // ../js/app_ui.js → __onEmotionChange
declare var __onFspkPending; // __onFspkPending (../js/fspk_entry.js)
declare var __openLive: string; // ../js/app_prefs.js → __openLive
declare var __opensheetEsc: (e: any) => void; // ../js/app_character.js → __opensheetEsc
declare var __opensheetEscBound: boolean; // ../js/app_character.js → __opensheetEscBound
declare var __pbApplyPendingOpts: { playerText: any; textFallback: boolean; _knowApplied: boolean; onAsyncResult: (res: any) => void; }; // ../rp/chat.js → __pbApplyPendingOpts
declare var __PENDING_UPLOAD__: { title: any; text: string; autoResume: true; }; // ../js/app_reader.js → __PENDING_UPLOAD__
declare var __pendingOpening: any; // ../js/app_character.js → __pendingOpening
declare var __peSnap: string; // ../app.js → __peSnap
declare var __plotBranchApplyFromReply: (replyText: any, travId: any, opts: any) => { ok: boolean; found: boolean; text: string; breaks: any[]; recorded: number; duplicates: number; errors: any[]; state: any; branch: any; branchBecameActive: boolean; auto: string; }; // ../rp/traverse.js → __plotBranchApplyFromReply
declare var __plotlineCarrySession: (runId: any, stageId: any, plotrunId: any) => { id: string; mode: string; worldKind: any; worldId: any; worldName: any; charName: any; identityId: any; directorMode: any; anchorTitle: any; entryChapter: any; entryPlace: any; entryEvent: any; openingHint: any; plotrunId: any; oocRemind: boolean; createdAt: number; updatedAt: number; }; // ../js/app_plotline.js → __plotlineCarrySession
declare var __plotlineNextStageImpl: (runId: any, stageId: any) => Promise<void>; // ../js/app_plotline.js → __plotlineNextStageImpl
declare var __plotPick: { text: string; ts: number; }; // ../js/app_plotline.js → __plotPick
declare var __plReviewOpen: boolean; // ../js/app_character.js → __plReviewOpen
declare var __plRippleLast: { cue: any; ripple: any; }; // ../js/app_character.js → __plRippleLast
declare var __plWorldTickRefresh: () => void; // ../js/app_character.js → __plWorldTickRefresh
declare var __qcfgResumeDraft: string; // ../js/app_quickcfg.js → __qcfgResumeDraft
declare var __regenOpeningBusy: boolean; // ../js/app_prefs.js → __regenOpeningBusy
declare var __relChronLast: { fileName: string; markdown: string; }; // ../js/app_relation.js → __relChronLast
declare var __retryAction: any; // ../js/app_rundata.js → __retryAction
declare var __rpWarmCachePromise: Promise<any>; // ../app.js → __rpWarmCachePromise
declare var __sceneAutoAbort: {}; // ../js/app_rundata.js → __sceneAutoAbort
declare var __sceneAutoPending: any; // ../js/app_rundata.js → __sceneAutoPending
declare var __sceneAutoSeq: {}; // ../js/app_rundata.js → __sceneAutoSeq
declare var __scrollKeepBegin: (key: any) => { key: any; top: number; }; // ../js/app_core.js → __scrollKeepBegin
declare var __scrollKeepEnd: (ctx: any) => void; // ../js/app_core.js → __scrollKeepEnd
declare var __scrollKeepReset: () => void; // ../js/app_core.js → __scrollKeepReset
declare var __searchUnfold: Set<any>; // ../js/app_prefs.js → __searchUnfold
declare var __setHeadHidden: (hide: any) => void; // ../js/app_picker.js → __setHeadHidden
declare var __showBars: () => void; // ../js/app_picker.js → __showBars
declare var __streamFollowState: () => { active: boolean; intent: boolean; lastTop: number; userDistance: number; programmatic: boolean; programmaticTarget: any; raf: number; generation: number; log: any; removeInputGuards: any; }; // ../js/app_picker.js → __streamFollowState（根别名）
declare var __streamMetrics: { textWrites: number; markdownCalls: number; htmlAppends: number; }; // ../js/app_picker.js → __streamMetrics（根别名）
declare var __stRegFilter: { pid: string; q: string; f: string; }; // ../js/app_lore.js → __stRegFilter
declare var __stRegSearch: { pid: string; texts: any[]; total: any; on: number; off: number; }; // ../js/app_lore.js → __stRegSearch
declare var __studyDraft: string; // ../js/app_study.js → __studyDraft
declare var __studyDraftSet: (v: any) => void; // ../js/app_study.js → __studyDraftSet
declare var __studyRefreshShelf: () => void; // ../js/app_study.js → __studyRefreshShelf
declare var __studyViewportSync: () => void; // ../js/app_study.js → __studyViewportSync
declare var __STYLE_PRESETS__: { id: string; name: string; sheet: { plot: { claim: string; evidence: string; }[]; creativity: { claim: string; evidence: string; }[]; development: { claim: string; evidence: string; }[]; language: { claim: string; evidence: string; }[]; }; signature_lines: string[]; taboos: string[]; source_novel: string; preset: true; created: number; }[]; // ../rp/style_presets.js → __STYLE_PRESETS__
declare var __theaterChooser: () => void; // ../js/app_chat_settings.js → __theaterChooser
declare var __theaterOpenFor: (rid: any, nm: any) => void; // ../js/app_chat_settings.js → __theaterOpenFor
declare var __theaterScroll: () => void; // ../js/app_chat_settings.js → __theaterScroll
declare var __travAutoNext: null; // ../js/app_plotline.js → __travAutoNext
declare var __travAutoState: { left: number; }; // ../js/app_plotline.js → __travAutoState
declare var __travEvents: any; // ../app.js → __travEvents
declare var __UP_PICK__: { title: any; text: string; }; // ../js/app_reader.js → __UP_PICK__
declare var __UP_SAVE_P__: any; // ../js/app_reader.js → __UP_SAVE_P__
declare var __UP_SAVED__: null; // ../js/app_reader.js → __UP_SAVED__
declare var __wbGenBusy: boolean; // ../js/app_shelf.js → __wbGenBusy
declare var __wipeAllData: (opts: any) => void; // ../app.js → __wipeAllData
declare var __writerBusy: boolean; // ../js/app_prefs.js → __writerBusy
declare var _achvFrom: "picker" | "settings"; // ../js/app_prefs.js → _achvFrom
declare var _gapfillDraft: { cardId: any; fields: {}; }; // ../app.js → _gapfillDraft
declare var _gapfillQueue: any; // ../app.js → _gapfillQueue
declare var _golden: { bookIdx: any; runId: string; novel: string; chars: any; charIdx: number; style: string; openingIdx: number; }; // ../app.js → _golden
declare var _goldenRuns: NdRunIndexItem[]; // ../app.js → _goldenRuns
declare var _goldenStyles: string[]; // ../app.js → _goldenStyles
declare var _idtDraft: null; // ../app.js → _idtDraft
declare var _localTtsOn: boolean; // ../js/app_tts.js → _localTtsOn
declare var _partyCands: any[]; // ../app.js → _partyCands
declare var _partyMain: any; // ../app.js → _partyMain
declare var _partySel: undefined[]; // ../app.js → _partySel
declare var _plotlineCtx: any; // ../js/app_character.js → _plotlineCtx
declare var _plSoul: string; // ../js/app_character.js → _plSoul
declare var _travLastSpeaker: any; // ../app.js → _travLastSpeaker
declare var _visionChars: any[]; // ../app.js → _visionChars
declare var _visionDataUrl: any; // ../app.js → _visionDataUrl
declare var _wbDraft: { kind: any; id: any; bg: any; anchors: any[]; }; // ../js/app_shelf.js → _wbDraft
declare var acceptCardEvo: (idx: any) => void; // ../js/app_character.js → acceptCardEvo
declare var achvUnlock: (id: any) => void; // ../js/app_prefs.js → achvUnlock
declare var aiLogAnalyze: (btn: any) => Promise<void>; // ../js/app_ailog.js → aiLogAnalyze
declare var aiLogClear: () => Promise<void>; // ../js/app_ailog.js → aiLogClear
declare var aiLogExport: () => Promise<void>; // ../js/app_ailog.js → aiLogExport
declare var aiLogImportFile: (input: any) => void; // ../js/app_ailog.js → aiLogImportFile
declare var aiLogIssueDel: (id: any) => void; // ../js/app_ailog.js → aiLogIssueDel
declare var aiLogIssueNext: (id: any) => void; // ../js/app_ailog.js → aiLogIssueNext
declare var aiLogIssueSrc: (id: any) => void; // ../js/app_ailog.js → aiLogIssueSrc
declare var aiLogIssueToggleEnable: (id: any) => Promise<void>; // ../js/app_ailog.js → aiLogIssueToggleEnable
declare var aiLogSelToggle: (el: any) => void; // ../js/app_ailog.js → aiLogSelToggle
declare var aiLogSetFilter: (f: any) => void; // ../js/app_ailog.js → aiLogSetFilter
declare var aiLogSetModel: (v: any) => void; // ../js/app_ailog.js → aiLogSetModel
declare var albumAdd: (id: any, runId: any, name: any) => void; // ../js/app_picker.js → albumAdd
declare var albumCreate: () => Promise<void>; // ../js/app_picker.js → albumCreate
declare var albumDel: (id: any) => Promise<void>; // ../js/app_picker.js → albumDel
declare var albumExport: (id: any) => void; // ../js/app_picker.js → albumExport
declare var albumImportFile: (input: any) => void; // ../js/app_picker.js → albumImportFile
declare var albumKindFilter: (k: any) => void; // ../js/app_memory.js → albumKindFilter
declare var albumPage: (id: any) => void; // ../js/app_picker.js → albumPage
declare var albumPick: (id: any) => void; // ../js/app_picker.js → albumPick
declare var albumRemoveCard: (id: any, runId: any, name: any) => void; // ../js/app_picker.js → albumRemoveCard
declare var albumRename: (id: any) => Promise<void>; // ../js/app_picker.js → albumRename
declare var ambientOnOpen: () => Promise<void>; // ../js/app_plotline.js → ambientOnOpen
declare var archiveBack: () => void; // ../js/app_character.js → archiveBack
declare var arcStageChange: (runId: any, nm: any) => void; // ../js/app_character.js → arcStageChange
declare var asrB64ToBlob: (b64: any, type: any) => Blob; // ../js/app_tts.js → asrB64ToBlob
declare var asrCfg: (cfg: any) => { engine: any; base: string; key: string; model: string; }; // ../js/app_tts.js → asrCfg
declare var asrCloudTranscribe: (blob: any, cfg: any) => Promise<any>; // ../js/app_tts.js → asrCloudTranscribe
declare var asrHandleWav: (b64: any) => Promise<void>; // ../js/app_tts.js → asrHandleWav
declare var asrMicClick: () => Promise<void>; // ../js/app_tts.js → asrMicClick
declare var asrMountMic: () => void; // ../js/app_tts.js → asrMountMic
declare var asrNoEngineHint: (probe: any, cfg: any) => "当前环境无原生识别（recognition=false）；请在「我的→设置→语音识别」切到云端并填写硅基流动 API Key。" | "云端识别缺少硅基流动 API Key；请在「我的→设置→语音识别」填写 Key。" | "当前环境无原生识别（recognition=false），且未配置硅基流动 API Key；请在「我的→设置→语音识别」填写 Key，或换到支持语音识别的手机 App 使用。" | "当前环境无原生识别；请在「我的→设置→语音识别」检查云端配置。" | "语音识别不可用；请检查「我的→设置→语音识别」。"; // ../js/app_tts.js → asrNoEngineHint
declare var asrProbe: () => Promise<{ recognition: boolean; onDevice: boolean; bridge: boolean; }>; // ../js/app_tts.js → asrProbe
declare var asrProbeSentence: (probe: any) => "可用：原生系统识别与离线识别均就绪" | "可用：原生系统识别就绪（离线识别不可用，走系统在线识别）" | "不可用：当前环境没有原生语音识别（桌面浏览器或系统未装识别服务）"; // ../js/app_tts.js → asrProbeSentence
declare var asrResolveEngine: (probe: any, cfg: any) => "none" | "native" | "cloud"; // ../js/app_tts.js → asrResolveEngine
declare var asrSaveSettings: () => boolean; // ../js/app_tts.js → asrSaveSettings
declare var asrSettingsCardHTML: () => string; // ../js/app_tts.js → asrSettingsCardHTML
declare var asrSettingsInit: () => void; // ../js/app_tts.js → asrSettingsInit
declare var asrState: () => string; // ../js/app_tts.js → asrState
declare var asrStripTags: (raw: any) => { text: string; emotion: string; }; // ../js/app_tts.js → asrStripTags
declare var asrTestNative: () => Promise<void>; // ../js/app_tts.js → asrTestNative
declare var asstChip: (text: any) => void; // ../js/app_chat_settings.js → asstChip
declare var asstClearHistory: () => Promise<void>; // ../js/app_chat_settings.js → asstClearHistory
declare var asstExecPending: (cardEl: any, doubleOk: any, actionId: any) => Promise<void>; // ../js/app_chat_settings.js → asstExecPending
declare var asstLogo: (size: any) => string; // ../icons.js → asstLogo
declare var asstLogoBind: () => void; // ../icons.js → asstLogoBind
declare var asstLogoState: (state: any) => void; // ../icons.js → asstLogoState
declare var asstNewSession: () => void; // ../js/app_chat_settings.js → asstNewSession
declare var asstOpenAdult: () => void; // ../js/app_chat_settings.js → asstOpenAdult
declare var asstOpenPComments: () => void; // ../js/app_chat_settings.js → asstOpenPComments
declare var asstOpenTheater: () => void; // ../js/app_chat_settings.js → asstOpenTheater
declare var asstStopRun: () => void; // ../js/app_chat_settings.js → asstStopRun
declare var asstSwitchSession: (id: any) => void; // ../js/app_chat_settings.js → asstSwitchSession
declare var asstToggleBanner: () => void; // ../js/app_chat_settings.js → asstToggleBanner
declare var asstToggleCtx: () => void; // ../js/app_chat_settings.js → asstToggleCtx
declare var atMention: (name: any) => void; // ../js/app_plotline.js → atMention
declare var autoSceneImgsAfterSend: (k: any, history: any, fromIdx: any, opts: any) => void; // ../js/app_rundata.js → autoSceneImgsAfterSend
declare var autoTtsMsg: (idx: any) => void; // ../js/app_tts.js → autoTtsMsg
declare var backupUiCardHTML; // backupUiCardHTML (../rp/backup_ui.js)
declare var backupUiClose; // backupUiClose (../rp/backup_ui.js)
declare var backupUiOpen; // backupUiOpen (../rp/backup_ui.js)
declare var backupUiSyncCard; // backupUiSyncCard (../rp/backup_ui.js)
declare var badgeTip: (id: any) => void; // ../js/app_character.js → badgeTip
declare var bagqAddItem: () => void; // ../js/app_bagquest.js → bagqAddItem
declare var bagqAddQuest: () => void; // ../js/app_bagquest.js → bagqAddQuest
declare var bagqDelItem: (id: any) => void; // ../js/app_bagquest.js → bagqDelItem
declare var bagqDelQuest: (id: any) => void; // ../js/app_bagquest.js → bagqDelQuest
declare var bagqSaveFavor: () => void; // ../js/app_bagquest.js → bagqSaveFavor
declare var bagqSaveTravItems: () => void; // ../js/app_bagquest.js → bagqSaveTravItems
declare var bagqToggleQuest: (id: any) => void; // ../js/app_bagquest.js → bagqToggleQuest
declare var bgmAssistantMount: () => void; // ../js/app_bgm.js → bgmAssistantMount
declare var bgPanel: { open: () => void; close: () => void; toggle: () => void; refresh: () => void; }; // ../js/app_bgm.js → bgPanel
declare var bgSrcUI: (m: any) => void; // ../js/app_chat_core.js → bgSrcUI
declare var bodyAiGen: (kind: any, id: any) => Promise<void>; // ../app.js → bodyAiGen
declare var bodyIdentity: (kind: any, id: any) => void; // ../app.js → bodyIdentity
declare var bodyReroll: (kind: any, id: any, fieldKey: any) => Promise<void>; // ../app.js → bodyReroll
declare var bodyStart: (kind: any, id: any) => void; // ../app.js → bodyStart
declare var bookRenameAsk: (id: any, fallback: any) => Promise<boolean>; // ../js/app_shelf.js → bookRenameAsk
declare var bookRenameResetAsk: (id: any, fallback: any) => Promise<boolean>; // ../js/app_shelf.js → bookRenameResetAsk
declare var capChatImgs: (h: any) => void; // ../js/app_rundata.js → capChatImgs
declare var cardGapfillGen: (cardId: any) => Promise<void>; // ../app.js → cardGapfillGen
declare var cardGapfillNext: (queue: any) => void; // ../app.js → cardGapfillNext
declare var cardGapfillPrompt: (cardId: any, keys: any, queue: any) => void; // ../app.js → cardGapfillPrompt
declare var cardGapfillSave: () => void; // ../app.js → cardGapfillSave
declare var cardRegexReset: (cid: any) => Promise<void>; // ../js/app_lore.js → cardRegexReset
declare var cardRegexToggle: (cid: any, i: any) => void; // ../js/app_lore.js → cardRegexToggle
declare var cardReportCopy: (id: any, format: any) => void; // ../js/app_shelf.js → cardReportCopy
declare var chapterPicker: () => void; // ../js/app_chapter.js → chapterPicker
declare var CHAR_PLOTS; // CHAR_PLOTS (../js/fspk_book.js)
declare var CHARAVATAR; // CHARAVATAR (../js/fspk_book.js)
declare var charDetail: (runId: any, name: any, back: any) => void; // ../js/app_character.js → charDetail
declare var CHARIMG; // CHARIMG (../js/fspk_book.js)
declare var charTab: (t: any) => void; // ../js/app_character.js → charTab
declare var chatSearchGo: (dir: any) => void; // ../js/app_prefs.js → chatSearchGo
declare var chatSearchInput: (v: any) => void; // ../js/app_prefs.js → chatSearchInput
declare var chatsumCount: () => void; // ../js/app_saves.js → chatsumCount
declare var chatWith: (runId: any, name: any) => void; // ../js/app_msgmenu.js → chatWith
declare var chatWithOpening: (runId: any, name: any, idx: any) => Promise<void>; // ../js/app_character.js → chatWithOpening
declare var chatWithScene: (runId: any, name: any) => void; // ../js/app_msgmenu.js → chatWithScene
declare var CHECKIN_M: number; // ../js/app_prefs.js → CHECKIN_M
declare var checkinMonth: (d: any) => void; // ../js/app_prefs.js → checkinMonth
declare var checkinQuick: () => void; // ../js/app_prefs.js → checkinQuick
declare var checkinUI: () => void; // ../js/app_prefs.js → checkinUI
declare var clearChat: () => Promise<void>; // ../js/app_chapter.js → clearChat
declare var clearGlobalWallpaper: () => Promise<void>; // ../js/app_chat_core.js → clearGlobalWallpaper
declare var clearWallpaperUI: () => Promise<void>; // ../js/app_chat_core.js → clearWallpaperUI
declare var closeAnimated: (el: any, cls: any) => void; // ../js/app_core.js → closeAnimated
declare var closeAssistant: () => void; // ../js/app_chat_settings.js → closeAssistant
declare var closeChatArchive; // closeChatArchive (../rp/chatarc.js)
declare var closeGiftSheet: () => void; // ../js/app_plotline.js → closeGiftSheet
declare var confirmCheck: (title: any, bodyHtml: any, checkLabel: any, okLabel: any) => Promise<any>; // ../js/app_saves.js → confirmCheck
declare var confirmCheck2: (title: any, bodyHtml: any, labels: any, okLabel: any) => Promise<any>; // ../js/app_saves.js → confirmCheck2
declare var copyCardJson: (runId: any, name: any) => void; // ../js/app_character.js → copyCardJson
declare var copyMsg: (idx: any) => void; // ../js/app_foreshadow.js → copyMsg
declare var copyTask: (id: any) => void; // ../js/app_lore.js → copyTask
declare var createActionManager: typeof import("../rp/action").createActionManager; // ../rp/action.js (UMD 导出)
declare var createArtStage: typeof import("../rp/art").createArtStage; // ../rp/art.js (UMD 导出)
declare var createCgGallery: typeof import("../rp/cg").createCgGallery; // ../rp/cg.js (UMD 导出)
declare var createCheck: typeof import("../rp/check").createCheck; // ../rp/check.js (UMD 导出)
declare var createDiary: typeof import("../rp/diary").createDiary; // ../rp/diary.js (UMD 导出)
declare var createFavorEngine: typeof import("../rp/status").createFavorEngine; // ../rp/status.js → createFavorEngine
declare var createNotificationCenter: typeof import("../rp/system").createNotificationCenter; // ../rp/system.js (UMD 导出)
declare var createSceneManager: typeof import("../rp/scene").createSceneManager; // ../rp/scene.js (UMD 导出)
declare var createTurnOrchestrator: typeof import("../rp/onturn").createTurnOrchestrator; // ../rp/onturn.js (UMD 导出)
declare var createZoneStore: typeof import("../rp/zonestore").createZoneStore; // ../rp/zonestore.js → createZoneStore
declare var delATask: (name: any, id: any) => Promise<void>; // ../app.js → delATask
declare var delCandidateMsg: (idx: any) => void; // ../js/app_plotline.js → delCandidateMsg
declare var delCustomThemeUI: (id: any) => Promise<void>; // ../js/app_prefs.js → delCustomThemeUI
declare var delMsg: (idx: any) => void; // ../js/app_foreshadow.js → delMsg
declare var delMsgAsk: (idx: any) => Promise<void>; // ../js/app_foreshadow.js → delMsgAsk
declare var delSaveSlot: (id: any) => Promise<boolean>; // ../js/app_saves.js → delSaveSlot
declare var delStPromptPreset: () => Promise<void>; // ../app.js → delStPromptPreset
declare var delTask: (id: any) => Promise<void>; // ../js/app_lore.js → delTask
declare var detailOpenAlbum: () => void; // ../js/app_character.js → detailOpenAlbum
declare var diagLogClear: () => void; // ../js/app_diag.js → diagLogClear
declare var diagLogCopy: () => void; // ../js/app_diag.js → diagLogCopy
declare var diagLogExport: () => void; // ../js/app_diag.js → diagLogExport
declare var diagLogRefresh: () => void; // ../js/app_diag.js → diagLogRefresh
declare var diagSettingsCardHTML: () => string; // ../js/app_diag.js → diagSettingsCardHTML
declare var diceInstrFor: (text: any, favor: any) => string; // ../js/app_plotline.js → diceInstrFor
declare var distillBackToPackages: () => void; // ../rp/distill_ui.js → distillBackToPackages
declare var doGouhuaImport: () => void; // ../js/app_foreshadow.js → doGouhuaImport
declare var doStChatImport: () => Promise<void>; // ../js/app_foreshadow.js → doStChatImport
declare var editATask: (name: any, id: any) => void; // ../app.js → editATask
declare var editCard: (src: any, id: any) => void; // ../app.js → editCard
declare var editMsg: (idx: any) => void; // ../js/app_msgmenu.js → editMsg
declare var editMsgCancel: (idx: any) => void; // ../js/app_msgmenu.js → editMsgCancel
declare var editMsgSave: (idx: any) => Promise<void>; // ../js/app_msgmenu.js → editMsgSave
declare var errLogClear: () => void; // ../js/app_diag.js → errLogClear
declare var errLogCopy: () => void; // ../js/app_diag.js → errLogCopy
declare var errLogExport: () => void; // ../js/app_diag.js → errLogExport
declare var errLogRefresh: () => void; // ../js/app_diag.js → errLogRefresh
declare var errSettingsCardHTML: () => string; // ../js/app_diag.js → errSettingsCardHTML
declare var exitChat: () => void; // ../js/app_picker.js → exitChat
declare var exitChatTo: (n: any) => void; // ../js/app_picker.js → exitChatTo
declare var exportCard: (id: any) => Promise<void>; // ../js/app_saves.js → exportCard
declare var exportChat: () => void; // ../js/app_picker.js → exportChat
declare var exportChatJsonl: () => void; // ../js/app_foreshadow.js → exportChatJsonl
declare var exportChatTxt: () => void; // ../js/app_foreshadow.js → exportChatTxt
declare var exportNovel: () => void; // ../js/app_memory.js → exportNovel
declare var exportStLore: (runId: any) => void; // ../js/app_lore.js → exportStLore
declare var exportStPersonaUI: () => void; // ../js/app_saves.js → exportStPersonaUI
declare var exportStPreset: () => void; // ../app.js → exportStPreset
declare var exportStRegex: () => void; // ../js/app_lore.js → exportStRegex
declare var factDel: (fid: any) => Promise<void>; // ../js/app_memory.js → factDel
declare var factForm: (fid: any) => void; // ../js/app_memory.js → factForm
declare var factSave: (fid: any) => void; // ../js/app_memory.js → factSave
declare var FavorEngine: typeof import("../rp/status").createFavorEngine; // ../rp/status.js → FavorEngine
declare var fetchModels: (silent: any) => Promise<any>; // ../app.js → fetchModels
declare var fillCardTemplate: (tid: any) => Promise<void>; // ../app.js → fillCardTemplate
declare var filterChars: (...args: any[]) => void; // ../js/app_shelf.js → filterChars
declare var filterSettings: (q: any) => void; // ../app.js → filterSettings
declare var finalizeStep: (id: any) => Promise<void>; // ../app.js → finalizeStep
declare var finishWriterUI: (id: any) => Promise<void>; // ../app.js → finishWriterUI
declare var fmtBytes: (b: any) => string; // ../app.js → fmtBytes
declare var fmtDur: (s: any) => string; // ../js/app_tts.js → fmtDur
declare var foldToggle: (btn: any, idx: any) => void; // ../js/app_msgmenu.js → foldToggle
declare var forceSpeaker: (n: any) => void; // ../js/app_group.js → forceSpeaker
declare var foreshadowChapter: (ch: any) => void; // ../js/app_foreshadow.js → foreshadowChapter
declare var FSPK_BOOK: typeof import("../js/fspk_book"); // ../js/fspk_book.js → FSPK_BOOK
declare var FSPK_ENTRY: typeof import("../js/fspk_entry"); // ../js/fspk_entry.js → FSPK_ENTRY
declare var FSPK_EXPORT: typeof import("../js/fspk_export"); // ../js/fspk_export.js → FSPK_EXPORT
declare var FSPK_IMPORT: typeof import("../js/fspk_import"); // ../js/fspk_import.js → FSPK_IMPORT
declare var FSPK_MANIFEST: typeof import("../js/fspk_manifest"); // ../js/fspk_manifest.js → FSPK_MANIFEST
declare var FSPK_PREVIEW: typeof import("../js/fspk_preview"); // ../js/fspk_preview.js → FSPK_PREVIEW
declare var FSPK_SEAL: typeof import("../js/fspk_seal"); // ../js/fspk_seal.js → FSPK_SEAL
declare var FSPK_SHARE: typeof import("../js/fspk_share"); // ../js/fspk_share.js → FSPK_SHARE
declare var FSPK_STORE: typeof import("../js/fspk_store"); // ../js/fspk_store.js → FSPK_STORE
declare var FSPK_ZIP: typeof import("../js/fspk_zip"); // ../js/fspk_zip.js → FSPK_ZIP
declare var fspkImportBarHTML; // fspkImportBarHTML (../js/fspk_entry.js)
declare var fspkOpenBook; // fspkOpenBook (../js/fspk_book.js)
declare var fsTab: (t: any) => void; // ../js/app_foreshadow.js → fsTab
declare var galleryZoom: (id: any) => void; // ../js/app_gallery.js → galleryZoom
declare var genCardUI: (id: any) => Promise<void>; // ../app.js → genCardUI
declare var generateRelationChronicle: () => { ok: false; sparse: true; markdown: string; downloaded?: undefined; fileName?: undefined; } | { ok: true; sparse: false; downloaded: boolean; fileName: string; markdown: string; }; // ../js/app_relation.js → generateRelationChronicle
declare var genMode: (m: any) => void; // ../app.js → genMode
declare var genPortrait: (runId: any, name: any) => void; // ../js/app_rundata.js → genPortrait
declare var globalWallpaperEditor: () => void; // ../js/app_chat_core.js → globalWallpaperEditor
declare var goldenOpening: () => void; // ../app.js → goldenOpening
declare var goldenPickChar: (i: any) => void; // ../app.js → goldenPickChar
declare var goldenSetChar: (ci: any) => void; // ../app.js → goldenSetChar
declare var goldenSetOpening: (oi: any) => void; // ../app.js → goldenSetOpening
declare var goldenSetStyle: (si: any) => void; // ../app.js → goldenSetStyle
declare var goldenStart: () => void; // ../app.js → goldenStart
declare var gRelAdd: () => void; // ../js/app_group.js → gRelAdd
declare var gRelDel: (i: any) => void; // ../js/app_group.js → gRelDel
declare var groupPicker: () => void; // ../js/app_shelf.js → groupPicker
declare var hbCheckOnce: () => Promise<void>; // ../js/app_chat_settings.js → hbCheckOnce
declare var icon: (name: any, size: any) => string; // ../icons.js → icon
declare var idNamePick: () => void; // ../app.js → idNamePick
declare var importedGroupPicker: () => void; // ../js/app_shelf.js → importedGroupPicker
declare var importFlowGrant: (cardId: any, pluginId: any, cap: any, el: any) => void; // ../app.js → importFlowGrant
declare var importFlowPanel: (cardId: any) => void; // ../app.js → importFlowPanel
declare var importGouhua: () => void; // ../js/app_foreshadow.js → importGouhua
declare var importStChat: () => void; // ../js/app_foreshadow.js → importStChat
declare var importStLore: (runId: any) => void; // ../js/app_lore.js → importStLore
declare var importStPersona: () => void; // ../js/app_saves.js → importStPersona
declare var importStPreset: () => void; // ../app.js → importStPreset
declare var importStPromptPreset: (input: any) => void; // ../app.js → importStPromptPreset
declare var importStRegex: () => void; // ../js/app_lore.js → importStRegex
declare var ironlawCount: () => void; // ../js/app_saves.js → ironlawCount
declare var isekaiFusion: (srcRunId: any, srcName: any, dstKey: any) => void; // ../app.js → isekaiFusion
declare var isekaiPickDst: (srcRunId: any, srcName: any) => void; // ../app.js → isekaiPickDst
declare var isekaiPickSrc: () => void; // ../app.js → isekaiPickSrc
declare var isekaiStart: (srcRunId: any, srcName: any, dstKey: any) => void; // ../app.js → isekaiStart
declare var loadSaveSlot: (id: any) => Promise<void>; // ../js/app_saves.js → loadSaveSlot
declare var loreDel: (runId: any, i: any) => Promise<void>; // ../js/app_lore.js → loreDel
declare var loreDryRun: (runId: any, presetSample: any) => void; // ../js/app_lore.js → loreDryRun
declare var loreDryRunFill: (runId: any) => void; // ../js/app_lore.js → loreDryRunFill
declare var loreDryRunRun: (runId: any) => void; // ../js/app_lore.js → loreDryRunRun
declare var loreEditor: (runId: any, backTo: any) => void; // ../js/app_lore.js → loreEditor
declare var loreForm: (runId: any, i: any) => void; // ../js/app_lore.js → loreForm
declare var loreGoBack: () => void; // ../js/app_lore.js → loreGoBack
declare var loreMove: (runId: any, i: any, dir: any) => void; // ../js/app_lore.js → loreMove
declare var loreSave: (runId: any, i: any) => void; // ../js/app_lore.js → loreSave
declare var loreToggle: (runId: any, i: any) => void; // ../js/app_lore.js → loreToggle
declare var maybeRecallNotify: () => boolean; // ../js/app_chat_settings.js → maybeRecallNotify
declare var memCopyCard: (id: any) => void; // ../js/app_memory.js → memCopyCard
declare var memDel: (id: any) => Promise<void>; // ../js/app_memory.js → memDel
declare var memEditForm: (id: any) => void; // ../js/app_memory.js → memEditForm
declare var memEditSave: (id: any) => void; // ../js/app_memory.js → memEditSave
declare var memoryNovel: () => void; // ../js/app_memory.js → memoryNovel
declare var memPin: (id: any) => void; // ../js/app_memory.js → memPin
declare var modelTagAdd: () => void; // ../app.js → modelTagAdd
declare var motionDuration: (el: any) => number; // ../rp/motion.js → motionDuration（根别名）
declare var motionReduced: () => boolean; // ../rp/motion.js → motionReduced（根别名）
declare var mountModal: (el: any) => void; // ../js/app_core.js → mountModal
declare var msgMenu: (idx: any) => void; // ../js/app_msgmenu.js → msgMenu
declare var msgPressEnd: () => void; // ../js/app_msgmenu.js → msgPressEnd
declare var msgPressStart: (ev: any, idx: any) => void; // ../js/app_msgmenu.js → msgPressStart
declare var msgSheet: (on: any, idx: any) => void; // ../js/app_msgmenu.js → msgSheet
declare var NAVSWIPE: { TABS: string[]; THRESHOLDS: { SLOP: number; DIST_RATIO: number; DIST_MIN: number; FLICK_MIN: number; FLICK_VELOCITY: number; }; enabled: () => boolean; setEnabled: (on: any) => void; bindSettingsCheckbox: () => void; adjacent: (nav: any, dir: any) => string; decide: (dx: any, vx: any, width: any) => number; isRootPage: () => boolean; blockedTarget: (el: any) => boolean; reset: () => void; cancel: () => void; state: () => { locked: boolean; dx: number; move: any; }; }; // ../js/app_navswipe.js → NAVSWIPE（根别名）
declare var ND_EPUB: typeof import("../rp/epub"); // ../rp/epub.js → ND_EPUB
declare var ND_LS_QUOTA_BYTES: number; // ../app.js → ND_LS_QUOTA_BYTES
declare var ND_QUOTA_BYTES: number; // ../app.js → ND_QUOTA_BYTES
declare var ND_STUDY_SVG: typeof import("../rp/study_visual"); // ../rp/study_visual.js → ND_STUDY_SVG
declare var ND_STUDY: typeof import("../rp/study"); // ../rp/study.js → ND_STUDY
declare var newChatSameRole: () => Promise<boolean>; // ../js/app_saves.js → newChatSameRole
declare var newSaveSlot: () => Promise<boolean>; // ../js/app_saves.js → newSaveSlot
declare var newWriter: () => void; // ../app.js → newWriter
declare var ngPlusRestart: (runId: any) => void; // ../js/app_plotline.js → ngPlusRestart
declare var novelDelConfirm: () => Promise<void>; // ../js/app_memory.js → novelDelConfirm
declare var novelExportTxt: () => void; // ../js/app_memory.js → novelExportTxt
declare var novelPlan: (force: any) => Promise<void>; // ../js/app_memory.js → novelPlan
declare var novelPolish: () => Promise<void>; // ../js/app_memory.js → novelPolish
declare var novelRead: () => void; // ../js/app_memory.js → novelRead
declare var novelReplanConfirm: () => Promise<void>; // ../js/app_memory.js → novelReplanConfirm
declare var novelRewriteDo: (i: any) => Promise<void>; // ../js/app_memory.js → novelRewriteDo
declare var novelRewriteUI: (i: any) => void; // ../js/app_memory.js → novelRewriteUI
declare var onboardConfig: () => void; // ../app.js → onboardConfig
declare var onboardDone: () => void; // ../app.js → onboardDone
declare var openAlbum: (runId: any, name: any, back: any) => void; // ../js/app_memory.js → openAlbum
declare var openAnimated: (el: any, cls: any) => void; // ../js/app_core.js → openAnimated
declare var openAssistant: () => void; // ../js/app_chat_settings.js → openAssistant
declare var openBgmPanel: () => void; // ../js/app_bgm.js → openBgmPanel
declare var openCardArchive: (runId: any, nm: any) => void; // ../js/app_character.js → openCardArchive
declare var openChar: (name: any) => void; // ../js/app_shelf.js → openChar
declare var openChatArchive; // openChatArchive (../rp/chatarc.js)
declare var openGiftSheet: (ev: any) => void; // ../js/app_plotline.js → openGiftSheet
declare var openOpenings5Studio: (runId: any, name: any, card: any) => void; // ../js/app_character.js → openOpenings5Studio
declare var openPCommentsQuick: (runId: any, name: any) => void; // ../js/app_character.js → openPCommentsQuick
declare var openReader: (bookId: any, back: any, chapter: any) => void; // ../js/app_reader.js → openReader
declare var openReaderFromRun: (bookId: any, runId: any) => void; // ../js/app_reader.js → openReaderFromRun
declare var openRelationArchive: (runId: any, name: any, back: any) => void; // ../js/app_relation.js → openRelationArchive
declare var openSaves: () => void; // ../js/app_saves.js → openSaves
declare var openSheet: (on: any, runId: any, name: any) => void; // ../js/app_character.js → openSheet
declare var openVarReplay: (runId: any, name: any) => void; // ../js/app_character.js → openVarReplay
declare var packAsstFold: () => void; // ../js/app_ui.js → packAsstFold
declare var partyBodyNext: (kind: any, id: any) => void; // ../app.js → partyBodyNext
declare var partyPickComps: (kind: any, id: any, main: any) => void; // ../app.js → partyPickComps
declare var partyPickMain: (kind: any, id: any) => void; // ../app.js → partyPickMain
declare var partyPickMainBody: (kind: any, id: any) => void; // ../app.js → partyPickMainBody
declare var partyPickMainSoul: (kind: any, id: any) => void; // ../app.js → partyPickMainSoul
declare var partyPickMainSoulGo: (kind: any, id: any, ix: any) => void; // ../app.js → partyPickMainSoulGo
declare var partySetup: () => void; // ../app.js → partySetup
declare var partyStart: (kind: any, id: any, main: any) => void; // ../app.js → partyStart
declare var partyToggleComp: (ix: any) => void; // ../app.js → partyToggleComp
declare var personaEditor: (scope: any, from: any) => void; // ../js/app_saves.js → personaEditor
declare var PICKER_TAG: string; // ../js/app_picker.js → PICKER_TAG
declare var pickGift: (id: any) => void; // ../js/app_plotline.js → pickGift
declare var pickOpening: (runId: any, name: any, idx: any) => void; // ../js/app_character.js → pickOpening
declare var pickOption: (idx: any, oi: any) => Promise<void>; // ../js/app_plotline.js → pickOption
declare var pickTag: (t: any) => void; // ../js/app_picker.js → pickTag
declare var pinChangeDo: () => Promise<void>; // ../js/app_prefs.js → pinChangeDo
declare var pinChangeUI: () => void; // ../js/app_prefs.js → pinChangeUI
declare var pinChatMsg: (idx: any) => void; // ../js/app_msgmenu.js → pinChatMsg
declare var pinRemoveUI: () => Promise<void>; // ../js/app_prefs.js → pinRemoveUI
declare var pinSet: () => Promise<void>; // ../js/app_prefs.js → pinSet
declare var pinUnlockScreen: () => Promise<any>; // ../js/app_prefs.js → pinUnlockScreen
declare var plotClearOutline: () => Promise<void>; // ../js/app_chapter.js → plotClearOutline
declare var plotEditor: () => Promise<void>; // ../js/app_chapter.js → plotEditor
declare var plotGoBack: () => void; // ../js/app_chapter.js → plotGoBack
declare var plotRestore: () => void; // ../js/app_chapter.js → plotRestore
declare var plotSave: () => void; // ../js/app_chapter.js → plotSave
declare var portraitDebug: () => void; // ../js/app_chat_hud.js → portraitDebug
declare var prefClearUI: () => Promise<void>; // ../js/app_prefrank.js → prefClearUI
declare var promptBpRestore: (i: any) => void; // ../js/app_chat_settings.js → promptBpRestore
declare var promptBpToggle: (kind: any) => void; // ../js/app_chat_settings.js → promptBpToggle
declare var promptDiag: (sub: any) => void; // ../js/app_chat_settings.js → promptDiag
declare var promptDiagToDryRun: () => void; // ../js/app_chat_settings.js → promptDiagToDryRun
declare var quickCfgSave: () => Promise<boolean>; // ../js/app_quickcfg.js → quickCfgSave
declare var quickGenAbort: () => void; // ../app.js → quickGenAbort
declare var quickGenCard: () => Promise<void>; // ../app.js → quickGenCard
declare var rateMsg: (idx: any, v: any) => void; // ../js/app_chat_hud.js → rateMsg
declare var rdChapterList: () => void; // ../js/app_reader.js → rdChapterList
declare var rdGo: (i: any) => void; // ../js/app_reader.js → rdGo
declare var rdSetFs: (d: any) => void; // ../js/app_reader.js → rdSetFs
declare var refreshEdgeFades: (root: any) => void; // ../js/app_shelf.js → refreshEdgeFades
declare var refreshPlotHud: () => void; // ../js/app_plotline.js → refreshPlotHud
declare var refreshRegenEntry: () => void; // ../js/app_plotline.js → refreshRegenEntry
declare var regenFromBar: () => Promise<void> | Promise<boolean>; // ../js/app_plotline.js → regenFromBar
declare var regenMsg: (instruction: any) => Promise<boolean>; // ../js/app_plotline.js → regenMsg
declare var regenMsgAt: (idx: any) => Promise<void>; // ../js/app_plotline.js → regenMsgAt
declare var regenTravOpening: () => Promise<void>; // ../js/app_prefs.js → regenTravOpening
declare var regexDel: (runId: any, name: any, i: any) => Promise<void>; // ../js/app_lore.js → regexDel
declare var regexEditor: (runId: any, name: any, backTo: any) => void; // ../js/app_lore.js → regexEditor
declare var regexForm: (runId: any, name: any, i: any) => void; // ../js/app_lore.js → regexForm
declare var regexGoBack: () => void; // ../js/app_lore.js → regexGoBack
declare var regexOffToggle: (on: any) => void; // ../js/app_lore.js → regexOffToggle
declare var regexSave: (runId: any, name: any, i: any) => void; // ../js/app_lore.js → regexSave
declare var regexToggle: (runId: any, name: any, i: any) => void; // ../js/app_lore.js → regexToggle
declare var relationArchiveBack: () => void; // ../js/app_relation.js → relationArchiveBack
declare var renameSaveSlot: (id: any) => Promise<boolean>; // ../js/app_saves.js → renameSaveSlot
declare var renderModelTags: () => void; // ../app.js → renderModelTags
declare var renderRegexList: (runId: any, name: any) => void; // ../js/app_lore.js → renderRegexList
declare var renderStorageCard: () => string; // ../app.js → renderStorageCard
declare var repAdjust: (d: any) => void; // ../js/app_chat_hud.js → repAdjust
declare var repEditor: () => void; // ../js/app_chat_hud.js → repEditor
declare var repickOption: () => Promise<void>; // ../js/app_plotline.js → repickOption
declare var resumeGroupHost: () => void; // ../js/app_group.js → resumeGroupHost
declare var resumeLastChat: () => void; // ../js/app_ui.js → resumeLastChat
declare var retryGhost: (idx: any) => Promise<void>; // ../js/app_plotline.js → retryGhost
declare var retryMemAnalyze: () => Promise<void>; // ../js/app_memory.js → retryMemAnalyze
declare var retryWorldcard: () => void; // ../js/app_shelf.js → retryWorldcard
declare var rewindMsg: (idx: any) => Promise<boolean>; // ../js/app_saves.js → rewindMsg
declare var rewriteMsg: (idx: any) => Promise<void>; // ../js/app_plotline.js → rewriteMsg
declare var RP_A11Y: { scan: (rootEl: any) => void; syncNav: () => void; }; // ../js/a11y.js → RP_A11Y（根别名）
declare var RP_ADJUDICATE: typeof import("../rp/adjudicate"); // ../rp/adjudicate.js (UMD 导出)
declare var RP_ADULT: typeof import("../rp/adult_ticket"); // ../rp/adult_ticket.js → RP_ADULT
declare var RP_AIFILL: typeof import("../rp/aifill"); // ../rp/aifill.js (UMD 导出)
declare var RP_AMBIENT: typeof import("../rp/ambient"); // ../rp/ambient.js (UMD 导出)
declare var RP_AUDIT: { ensure: (runId: any) => any; rulingLines: (runId: any, names: any, cap: any) => any[]; appellationLines: (runId: any, speakers: any, cap: any) => any[]; _cons: (runId: any) => any; _apps: (runId: any) => any; }; // ../rp/audit.js → RP_AUDIT
declare var RP_BACKUP_AUTO: typeof import("../rp/backup_auto"); // ../rp/backup_auto.js → RP_BACKUP_AUTO
declare var RP_BACKUP_BRIDGE: typeof import("../rp/backup_bridge"); // ../rp/backup_bridge.js → RP_BACKUP_BRIDGE
declare var RP_BACKUP_PKG: typeof import("../rp/backup_pkg"); // ../rp/backup_pkg.js → RP_BACKUP_PKG
declare var RP_BACKUP_RESTORE: typeof import("../rp/backup_restore"); // ../rp/backup_restore.js → RP_BACKUP_RESTORE
declare var RP_BACKUP_UI: typeof import("../rp/backup_ui"); // ../rp/backup_ui.js → RP_BACKUP_UI
declare var RP_BACKUP: typeof import("../rp/backup"); // ../rp/backup.js → RP_BACKUP
declare var RP_BEATS: typeof import("../rp/beats"); // ../rp/beats.js → RP_BEATS
declare var RP_BGM_AUTO: typeof import("../rp/bgm_auto"); // ../rp/bgm_auto.js → RP_BGM_AUTO
declare var RP_BGM: typeof import("../rp/bgm"); // ../rp/bgm.js → RP_BGM
declare var RP_BLOBSTORE: typeof import("../rp/blobstore"); // ../rp/blobstore.js → RP_BLOBSTORE
declare var RP_BONDS: typeof import("../rp/bonds"); // ../rp/bonds.js (UMD 导出)
declare var RP_CALENDAR: typeof import("../rp/calendar"); // ../rp/calendar.js → RP_CALENDAR
declare var RP_CARD_REGEX: { sanitizeScripts: (raw: any) => any[]; parseScripts: (raw: any) => any[]; normalizeScripts: (raw: any) => any[]; scriptsForCard: (card: any) => any; getScriptsForCard: (card: any) => any; cardForChat: (chat: any) => any; cardForTrav: (trav: any) => any; currentCard: () => any; currentScripts: () => any[]; activeScripts: (cardOrOpts: any, chat: any) => any[]; regexSetDisabled: (cardId: any, idx: any, disabled: any) => boolean; regexResetDisabled: (cardId: any) => boolean; _offKey: (cardId: any) => string; _loadOff: (cardId: any) => any; }; // ../rp/preset.js → RP_CARD_REGEX
declare var RP_CHATARC: typeof import("../rp/chatarc"); // ../rp/chatarc.js (UMD 导出)
declare var RP_COMPONENTS: typeof import("../rp/components"); // ../rp/components.js → RP_COMPONENTS
declare var RP_DARKLINES: typeof import("../rp/darklines"); // ../rp/darklines.js → RP_DARKLINES
declare var RP_DETONE: typeof import("../rp/soul_detone"); // ../rp/soul_detone.js → RP_DETONE
declare var RP_DIAG: { MAX: number; PREF: string; ERR_MAX: number; ERR_KEY: string; enabled: () => boolean; stats: () => { n: number; max: number; enabled: boolean; seq: number; dropped: number; }; events: () => any[]; text: () => string; clear: () => void; setEnabled: (on: any) => boolean; record: (type: any, data: any) => { i: number; t: number; type: any; nav: string; }; nav: (from: any, to: any, token: any, opt: any) => void; owner: (label: any, token: any, extra: any) => void; guardDrop: (tok: any, now: any, fn: any) => void; stale: (tok: any, now: any) => void; errors: () => any[]; errorText: () => string; errorStats: () => { n: number; max: number; dropped: number; persistFailed: boolean; }; clearErrors: () => void; recordError: (data: any) => { t: number; kind: any; message: any; stack: any; source: any; line: number; col: number; route: any; build: any; }; }; // ../js/app_diag.js → RP_DIAG
declare var RP_DISTILL_BUILTIN: { seed: () => void; ensureBooks: () => number; director: (runId: any) => any; }; // ../rp/distill_builtin.js → RP_DISTILL_BUILTIN
declare var RP_DIVERGENCE: typeof import("../rp/divergence"); // ../rp/divergence.js → RP_DIVERGENCE
declare var RP_EVENTS: typeof import("../rp/events"); // ../rp/events.js → RP_EVENTS
declare var RP_FATE: typeof import("../rp/fate"); // ../rp/fate.js (UMD 导出)
declare var RP_FORE: typeof import("../rp/foreshadow"); // ../rp/foreshadow.js (UMD 导出)
declare var RP_GOUHUA: typeof import("../rp/gouhua"); // ../rp/gouhua.js (UMD 导出)
declare var RP_IMAGEPACK: typeof import("../rp/imagepack"); // ../rp/imagepack.js → RP_IMAGEPACK
declare var RP_IMGLOOK: typeof import("../rp/imglook"); // ../rp/imglook.js → RP_IMGLOOK
declare var RP_IMGSTORE: typeof import("../rp/imgstore"); // ../rp/imgstore.js → RP_IMGSTORE
declare var RP_IMPORTFLOW; // RP_IMPORTFLOW (../rp/importflow.js)
declare var RP_LAZY: { ensureGroup: (name: any) => any; groupReady: (name: any) => boolean; groups: { pkg: string[]; distillpkg: string[]; studyui: string[]; fspk: string[]; assistant: string[]; backup: string[]; distill: string[]; }; ensureRun: (runId: any) => any; ensureRuns: (ids: any) => Promise<any[]>; ensureAllRuns: () => Promise<any[]>; ensureRunFs: (runId: any, field: any) => any; ensureData: (name: any) => any; dataFiles: { foreshadow_cal: string; char_plots: string; }; }; // ../rp/lazy.js → RP_LAZY
declare var RP_LEDGER: typeof import("../rp/ledger"); // ../rp/ledger.js → RP_LEDGER
declare var RP_LETTERS: { KEY: string; MAX_PER_CHAT: number; MAX_UNREAD: number; list: (chatKey: any) => any; unread: (chatKey: any) => number; add: (chatKey: any, items: any) => any; plan: (o: any) => { id: string; ts: number; name: string; daypart: string; place: any; act: any; kind: string; text: string; read: boolean; accepted: boolean; }[]; onOpen: (chatKey: any, runId: any, name: any, now: any, favor: any, absenceMs: any) => any; markRead: (chatKey: any, id: any) => boolean; markAccepted: (chatKey: any, id: any) => boolean; find: (chatKey: any, id: any) => any; mountHead: () => void; updateBadge: () => void; openSheet: () => boolean; closeSheet: () => void; acceptLetter: (id: any) => boolean; _load: () => any; }; // ../rp/ambient.js (UMD 顶层 var)
declare var RP_LIFESIM: typeof import("../rp/lifesim"); // ../rp/lifesim.js (UMD 导出)
declare var RP_LIMITS: typeof import("../rp/limits"); // ../rp/limits.js → RP_LIMITS
declare var RP_LINES: typeof import("../rp/lines"); // ../rp/lines.js → RP_LINES
declare var RP_MEMORYSLOTS: typeof import("../rp/memoryslots"); // ../rp/memoryslots.js → RP_MEMORYSLOTS
declare var RP_NOVEL: typeof import("../rp/novel"); // ../rp/novel.js (UMD 导出)
declare var RP_OPENINGS5: typeof import("../rp/openings5"); // ../rp/openings5.js → RP_OPENINGS5
declare var RP_OUTLINE: typeof import("../rp/outline"); // ../rp/outline.js → RP_OUTLINE
declare var RP_PCOMMENTS_UI: typeof import("../js/app_pcomments"); // ../js/app_pcomments.js → RP_PCOMMENTS_UI
declare var RP_PCOMMENTS: typeof import("../rp/pcomments"); // ../rp/pcomments.js → RP_PCOMMENTS
declare var RP_PLOTBRANCH: typeof import("../rp/plotbranch"); // ../rp/plotbranch.js → RP_PLOTBRANCH
declare var RP_POINTS: typeof import("../rp/points"); // ../rp/points.js → RP_POINTS
declare var RP_PPA: typeof import("../rp/ppa"); // ../rp/ppa.js → RP_PPA
declare var RP_PREFSIG: typeof import("../rp/prefsignal"); // ../rp/prefsignal.js → RP_PREFSIG
declare var RP_PRESET_BUILTINS: any[]; // ../rp/preset_builtin.js → RP_PRESET_BUILTINS
declare var RP_PRESET: { list: () => any[]; listMeta: () => { id: any; name: any; builtin: boolean; promptCount: any; enabledCount: number; }[]; get: (id: any) => any; getParams: (id: any) => any; save: (p: any) => boolean; remove: (id: any) => boolean; parseFile: (json: any, fallbackName: any) => { ok: boolean; err: string; preset?: undefined; } | { ok: boolean; preset: { id: string; name: string; at: number; params: { temperature: number; top_p: number; maxTokens: number; maxContext: number; }; prompts: any[]; regexScripts: any[]; }; err?: undefined; }; expandMacros: (text: any, charName: any, userName: any) => string; evalMacros: (text: any, ctx: any) => string; newScope: () => { vars: {}; }; assemble: (preset: any, parts: any) => any[]; sysTokens: (preset: any, parts: any) => number; addEntry: (pid: any, entry: any) => any; updateEntry: (pid: any, i: any, fields: any) => any; moveEntry: (pid: any, i: any, delta: any) => any; deleteEntry: (pid: any, i: any) => any; normEntry: (e: any, idx: any) => { name: string; role: any; content: string; marker: boolean; identifier: string; enabled: boolean; group: string; injection_position: string; injection_depth: number; pos: any; }; regexSetDisabled: (pid: any, idx: any, disabled: any) => boolean; regexResetDisabled: (pid: any) => boolean; regexOverrides: (pid: any) => any; effectiveRegexScripts: (preset: any) => any; effectivePrompts: (preset: any) => any; LS_KEY: string; GLOBALS_KEY: string; }; // ../rp/preset.js → RP_PRESET
declare var RP_RELARCHIVE: typeof import("../rp/relation_archive"); // ../rp/relation_archive.js → RP_RELARCHIVE
declare var RP_RULES: typeof import("../rp/rules"); // ../rp/rules.js → RP_RULES
declare var RP_SCHEME: typeof import("../rp/scheme"); // ../rp/scheme.js (UMD 导出)
declare var RP_SCRIPTAPI: typeof import("../rp/scriptapi"); // ../rp/scriptapi.js → RP_SCRIPTAPI
declare var RP_SECURE: typeof import("../rp/securekey"); // ../rp/securekey.js → RP_SECURE
declare var RP_SELFCHECK: typeof import("../rp/selfcheck"); // ../rp/selfcheck.js → RP_SELFCHECK
declare var RP_SHORTCUTS: typeof import("../rp/shortcuts"); // ../rp/shortcuts.js → RP_SHORTCUTS
declare var RP_SOUL_CFG: typeof import("../rp/soul_config"); // ../rp/soul_config.js → RP_SOUL_CFG
declare var RP_SOUL_DATA: typeof import("../rp/soul_data"); // ../rp/soul_data.js → RP_SOUL_DATA
declare var RP_SOUL_DEBUG: typeof import("../rp/soul_debug"); // ../rp/soul_debug.js → RP_SOUL_DEBUG
declare var RP_SOUL_GEN: typeof import("../rp/soul_gen"); // ../rp/soul_gen.js → RP_SOUL_GEN
declare var RP_SOUL_GROUP: typeof import("../rp/soul_group"); // ../rp/soul_group.js → RP_SOUL_GROUP
declare var RP_SOUL_H: typeof import("../rp/soul_h"); // ../rp/soul_h.js → RP_SOUL_H
declare var RP_SOUL_I: typeof import("../rp/soul_i"); // ../rp/soul_i.js → RP_SOUL_I
declare var RP_SOUL_J: typeof import("../rp/soul_j"); // ../rp/soul_j.js → RP_SOUL_J
declare var RP_SOUL_K: typeof import("../rp/soul_k"); // ../rp/soul_k.js → RP_SOUL_K
declare var RP_SOUL_KV: typeof import("../rp/soul_kv"); // ../rp/soul_kv.js → RP_SOUL_KV
declare var RP_SOUL_L: typeof import("../rp/soul_l"); // ../rp/soul_l.js → RP_SOUL_L
declare var RP_SOUL_M: typeof import("../rp/soul_m"); // ../rp/soul_m.js → RP_SOUL_M
declare var RP_SOUL_MEM: typeof import("../rp/soul_mem"); // ../rp/soul_mem.js → RP_SOUL_MEM
declare var RP_SOUL_MODEL: typeof import("../rp/soul_model"); // ../rp/soul_model.js → RP_SOUL_MODEL
declare var RP_SOUL_N: typeof import("../rp/soul_n"); // ../rp/soul_n.js → RP_SOUL_N
declare var RP_SOUL_O: typeof import("../rp/soul_o"); // ../rp/soul_o.js → RP_SOUL_O
declare var RP_SOUL_ORCH: typeof import("../rp/soul_orch"); // ../rp/soul_orch.js → RP_SOUL_ORCH
declare var RP_SOUL_P: typeof import("../rp/soul_p"); // ../rp/soul_p.js → RP_SOUL_P
declare var RP_SOUL_Q: typeof import("../rp/soul_q"); // ../rp/soul_q.js → RP_SOUL_Q
declare var RP_SOUL_R: typeof import("../rp/soul_r"); // ../rp/soul_r.js → RP_SOUL_R
declare var RP_SOUL_RT: typeof import("../rp/soul_runtime"); // ../rp/soul_runtime.js → RP_SOUL_RT
declare var RP_SOUL_S: typeof import("../rp/soul_s"); // ../rp/soul_s.js → RP_SOUL_S
declare var RP_SOUL_SYNC: typeof import("../rp/soul_sync"); // ../rp/soul_sync.js → RP_SOUL_SYNC
declare var RP_SOUL_T: typeof import("../rp/soul_t"); // ../rp/soul_t.js → RP_SOUL_T
declare var RP_SOUL_U: typeof import("../rp/soul_u"); // ../rp/soul_u.js → RP_SOUL_U
declare var RP_SOUL_UX: typeof import("../rp/soul_ux"); // ../rp/soul_ux.js → RP_SOUL_UX
declare var RP_SOUL_V: typeof import("../rp/soul_v"); // ../rp/soul_v.js → RP_SOUL_V
declare var RP_SOUL_W: typeof import("../rp/soul_w"); // ../rp/soul_w.js → RP_SOUL_W
declare var RP_SOUL_WARM: typeof import("../rp/soul_warm"); // ../rp/soul_warm.js → RP_SOUL_WARM
declare var RP_SOUL_X: typeof import("../rp/soul_x"); // ../rp/soul_x.js → RP_SOUL_X
declare var RP_SOUL: typeof import("../rp/soul"); // ../rp/soul.js → RP_SOUL
declare var RP_SPACE: typeof import("../rp/space"); // ../rp/space.js → RP_SPACE
declare var RP_ST_REGEX: { applyPrompt: (messages: any, scripts: any, opts: any) => any; applyDisplay: (text: any, role: any, scripts: any, opts: any) => { text: string; blocks: any[]; }; balanceTags: (text: any) => string; compile: (r: any) => RegExp; _sanitize: (html: any) => string; }; // ../rp/preset.js → RP_ST_REGEX
declare var RP_STAGE_STATE: typeof import("../rp/stage_state"); // ../rp/stage_state.js → RP_STAGE_STATE
declare var RP_STUDY_EXAM: typeof import("../rp/study_exam"); // ../rp/study_exam.js → RP_STUDY_EXAM
declare var RP_TAVERN_SKIN: typeof import("../rp/tavern_skin"); // ../rp/tavern_skin.js → RP_TAVERN_SKIN
declare var RP_THEATER_FACE: typeof import("../rp/theater_face"); // ../rp/theater_face.js → RP_THEATER_FACE
declare var RP_THEATER_LIGHT: typeof import("../rp/theater_light"); // ../rp/theater_light.js → RP_THEATER_LIGHT
declare var RP_THEATER: typeof import("../rp/theater"); // ../rp/theater.js → RP_THEATER
declare var RP_VARBLOCK: typeof import("../rp/varblock"); // ../rp/varblock.js → RP_VARBLOCK
declare var RP_VARS: typeof import("../rp/vars"); // ../rp/vars.js → RP_VARS
declare var RP_VARSADAPTER: typeof import("../rp/varsadapter"); // ../rp/varsadapter.js → RP_VARSADAPTER
declare var RP_VERIFY: typeof import("../rp/verify"); // ../rp/verify.js (UMD 导出)
declare var RP_VIBE: typeof import("../rp/vibecreate"); // ../rp/vibecreate.js (UMD 导出)
declare var RP_WARN: typeof import("../rp/warn"); // ../rp/warn.js → RP_WARN
declare var RP_WIRING: typeof import("../rp/wiring"); // ../rp/wiring.js (UMD 导出)
declare var RP_WORLDRULES: typeof import("../rp/worldrules"); // ../rp/worldrules.js → RP_WORLDRULES
declare var RP_WORLDTICK: typeof import("../rp/worldtick"); // ../rp/worldtick.js → RP_WORLDTICK
declare var RP_ZONES: typeof import("../rp/zones"); // ../rp/zones.js → RP_ZONES
declare var rpTip: (fn: any, dur: any) => void; // ../js/app_prefs.js → rpTip
declare var rpToast: (msg: any, action: any) => void; // ../js/app_prefs.js → rpToast
declare var runATaskNow: (name: any, id: any) => Promise<void>; // ../app.js → runATaskNow
declare var saveATask: (name: any, id: any) => void; // ../app.js → saveATask
declare var saveCardEdit: (src: any, id: any) => void; // ../app.js → saveCardEdit
declare var saveCfgUI: () => Promise<void>; // ../app.js → saveCfgUI
declare var saveChatParams: () => void; // ../js/app_chat_settings.js → saveChatParams
declare var saveChatSoulProfile: () => void; // ../js/app_chat_settings.js → saveChatSoulProfile
declare var saveChatStage: () => void; // ../js/app_chat_settings.js → saveChatStage
declare var saveChatStPreset: () => void; // ../js/app_chat_settings.js → saveChatStPreset
declare var saveChatSumUI: () => void; // ../js/app_saves.js → saveChatSumUI
declare var saveConciseUI: () => void; // ../js/app_saves.js → saveConciseUI
declare var saveCustomThemeUI: () => Promise<void>; // ../js/app_prefs.js → saveCustomThemeUI
declare var saveGlobalWallpaper: (url: any, opts: any) => Promise<void>; // ../js/app_chat_core.js → saveGlobalWallpaper
declare var saveHbUI: () => void; // ../js/app_chat_settings.js → saveHbUI
declare var saveIronLawUI: () => void; // ../js/app_saves.js → saveIronLawUI
declare var saveNotifyUI: () => void; // ../js/app_chat_settings.js → saveNotifyUI
declare var savePersonaUI: (scope: any, from: any) => void; // ../js/app_saves.js → savePersonaUI
declare var saveRpCfgUI: () => void; // ../app.js → saveRpCfgUI
declare var saveTask: () => void; // ../js/app_lore.js → saveTask
declare var saveWallpaper: (url: any, opts: any) => Promise<void>; // ../js/app_chat_core.js → saveWallpaper
declare var saveWallpaperTheme: (themeId: any) => Promise<void>; // ../js/app_chat_core.js → saveWallpaperTheme
declare var sceneImgForm: (idx: any) => void; // ../js/app_rundata.js → sceneImgForm
declare var scrollChatToBottom: (opts: any) => void; // ../js/app_picker.js → scrollChatToBottom
declare var sendAssistant: () => Promise<void>; // ../js/app_chat_settings.js → sendAssistant
declare var sendChat: () => void; // ../js/app_plotline.js → sendChat
declare var sendChatText: (text: any) => Promise<boolean | { history: any; failed: boolean; code: string; inputAccepted: boolean; duplicate?: undefined; aborted?: undefined; stale?: undefined; stats?: undefined; speakers?: undefined; speaker?: undefined; host?: undefined; state?: undefined; } | { history: any; failed: boolean; duplicate: boolean; inputAccepted: boolean; code?: undefined; aborted?: undefined; stale?: undefined; stats?: undefined; speakers?: undefined; speaker?: undefined; host?: undefined; state?: undefined; } | { history: any; aborted: boolean; stale: boolean; failed: boolean; inputAccepted: boolean; code?: undefined; duplicate?: undefined; stats?: undefined; speakers?: undefined; speaker?: undefined; host?: undefined; state?: undefined; } | { history: any; failed: boolean; inputAccepted: boolean; stats: { maxCtx: any; avail: number; sysTokens: number; histTokens: number; histKept: number; histDropped: number; droppedSegs: any[]; segTokens: { rules_chat: number; pcomments: number; memory_slots: number; components: number; zones: number; adult: number; points: number; }; memPools: { important: { tokens: number; items: number; dropped: number; }; recent: { tokens: number; items: number; dropped: number; }; similar: { tokens: number; items: number; dropped: number; }; }; memHits: any[]; loreHits: any[]; loreHitDetails: any; preset: any; concise: boolean; plotDecision: any; stPreset: any; stDropped: any[]; }; code?: undefined; duplicate?: undefined; aborted?: undefined; stale?: undefined; speakers?: undefined; speaker?: undefined; host?: undefined; state?: undefined; } | { history: any; aborted: boolean; failed: boolean; inputAccepted: boolean; speakers: any[]; speaker: any; stats: { maxCtx: any; avail: number; sysTokens: number; histTokens: number; histKept: number; histDropped: number; droppedSegs: any[]; segTokens: { rules_chat: number; pcomments: number; memory_slots: number; components: number; zones: number; adult: number; points: number; }; memPools: { important: { tokens: number; items: number; dropped: number; }; recent: { tokens: number; items: number; dropped: number; }; similar: { tokens: number; items: number; dropped: number; }; }; memHits: any[]; loreHits: any[]; loreHitDetails: any; preset: any; concise: boolean; plotDecision: any; stPreset: any; stDropped: any[]; }; host: boolean; state: any; code?: undefined; duplicate?: undefined; stale?: undefined; }>; // ../js/app_plotline.js → sendChatText
declare var sendWriterMsg: (id: any) => Promise<void>; // ../js/app_prefs.js → sendWriterMsg
declare var setAsSpeaker: (v: any) => void; // ../js/app_plotline.js → setAsSpeaker
declare var setAsstFollowThemeUI: (v: any) => void; // ../js/app_prefs.js → setAsstFollowThemeUI
declare var setChatBg: (url: any) => void; // ../js/app_chat_core.js → setChatBg
declare var setChatStyleUI: (id: any) => void; // ../js/app_prefs.js → setChatStyleUI
declare var setChatWallThemeUI: (tid: any) => Promise<void>; // ../js/app_chat_core.js → setChatWallThemeUI
declare var setFontScale: (v: any) => void; // ../js/app_prefs.js → setFontScale
declare var setFontUI: (id: any) => void; // ../js/app_prefs.js → setFontUI
declare var setGroupOrder: (v: any) => void; // ../js/app_group.js → setGroupOrder
declare var setMotionSpeedUI: (id: any) => void; // ../js/app_prefs.js → setMotionSpeedUI
declare var setMotionUI: (id: any) => void; // ../js/app_prefs.js → setMotionUI
declare var setPerson: (id: any) => void; // ../js/app_chapter.js → setPerson
declare var setPov: (id: any) => void; // ../js/app_chapter.js → setPov
declare var setSegDefaultUI: (id: any) => void; // ../js/app_prefs.js → setSegDefaultUI
declare var setTalkVal: (n: any, v: any) => void; // ../js/app_group.js → setTalkVal
declare var setThemeUI: (id: any) => void; // ../js/app_prefs.js → setThemeUI
declare var settingsFoldEnsureGroup: (id: any) => Element; // ../js/app_prefrank.js → settingsFoldEnsureGroup
declare var settingsFoldFilter: (q: any) => void; // ../js/app_prefrank.js → settingsFoldFilter
declare var settingsFoldFocusCard: (focus: any) => Element; // ../js/app_prefrank.js → settingsFoldFocusCard
declare var settingsFoldIndex: { groups: { id: string; title: string; summary: string; keywords: string; }[]; resolveGroupByFocus: (focus: any) => any; matchesGroupIndex: (id: any, ql: any) => boolean; }; // ../js/app_prefrank.js → settingsFoldIndex
declare var settingsFoldMemory: () => {}; // ../js/app_prefrank.js → settingsFoldMemory
declare var settingsFoldMount: () => void; // ../js/app_prefrank.js → settingsFoldMount
declare var settingsFoldRenderLazy: (root: any, builders: any, opts: any) => void; // ../js/app_prefrank.js → settingsFoldRenderLazy
declare var settingsFoldSetOpen: (group: any, open: any, remember: any) => void; // ../js/app_prefrank.js → settingsFoldSetOpen
declare var setTShadowUI: (id: any) => void; // ../js/app_prefs.js → setTShadowUI
declare var showAchv: (from: any) => void; // ../js/app_prefs.js → showAchv
declare var showAiAnalysis: (i: any) => void; // ../js/app_ailog.js → showAiAnalysis
declare var showAiLog: () => void; // ../js/app_ailog.js → showAiLog
declare var showAiLogDetail: (id: any) => void; // ../js/app_ailog.js → showAiLogDetail
declare var showATasks: (name: any) => Promise<void>; // ../app.js → showATasks
declare var showCardEvo: () => void; // ../js/app_character.js → showCardEvo
declare var showChatSettings: () => void; // ../js/app_chat_settings.js → showChatSettings
declare var showDiagLog: () => void; // ../js/app_diag.js → showDiagLog
declare var showErrLog: () => void; // ../js/app_diag.js → showErrLog
declare var showForeshadow: () => Promise<void>; // ../js/app_foreshadow.js → showForeshadow
declare var showFspkPreview; // showFspkPreview (../js/fspk_preview.js)
declare var showNovel3: () => void; // ../js/app_memory.js → showNovel3
declare var showOnboard: (step: any) => void; // ../app.js → showOnboard
declare var showPrefPanel: () => void; // ../js/app_prefrank.js → showPrefPanel
declare var showRelManager: () => void; // ../js/app_character.js → showRelManager
declare var showSystem: () => void; // ../js/app_chat_settings.js → showSystem
declare var showWriter: () => void; // ../app.js → showWriter
declare var shrinkImgForStore: (dataUrl: any) => Promise<any>; // ../js/app_rundata.js → shrinkImgForStore
declare var shuffleOpts: (idx: any, btn: any) => Promise<void>; // ../js/app_chat_hud.js → shuffleOpts
declare var simEditor: () => void; // ../js/app_chat_hud.js → simEditor
declare var soulAnchors: (runId: any, name: any) => void; // ../app.js → soulAnchors
declare var soulStart: (runId: any, name: any) => Promise<void>; // ../app.js → soulStart
declare var startGroupChat: () => void; // ../js/app_shelf.js → startGroupChat
declare var startWriter: () => void; // ../app.js → startWriter
declare var stopGen: () => void; // ../js/app_plotline.js → stopGen
declare var stopGroupHost: () => void; // ../js/app_group.js → stopGroupHost
declare var storageUsage: () => { total: number; lsTotal: number; quota: number; lsQuota: number; fileBytes: number; fileCount: number; groups: { label: string; bytes: number; keys: number; }[]; }; // ../app.js → storageUsage
declare var storeCleanup: () => Promise<void>; // ../js/app_prefs.js → storeCleanup
declare var storeDel: (store: any, id: any) => Promise<void>; // ../js/app_memory.js → storeDel
declare var storeForm: (store: any, id: any) => void; // ../js/app_memory.js → storeForm
declare var storeSave: (store: any, id: any) => void; // ../js/app_memory.js → storeSave
declare var stPresetAddEntry: (pid: any) => void; // ../app.js → stPresetAddEntry
declare var stPresetCloneToMine: (pid: any) => void; // ../js/app_prefs.js → stPresetCloneToMine
declare var stPresetDelEntry: (pid: any, i: any) => Promise<void>; // ../app.js → stPresetDelEntry
declare var stPresetEntries: () => void; // ../app.js → stPresetEntries
declare var stPresetEntryBack: (pid: any) => Promise<void>; // ../js/app_prefs.js → stPresetEntryBack
declare var stPresetEntryDetail: (pid: any, i: any) => void; // ../app.js → stPresetEntryDetail
declare var stPresetMoveEntry: (pid: any, i: any, delta: any) => void; // ../app.js → stPresetMoveEntry
declare var stPresetSaveEntry: (pid: any, i: any) => void; // ../app.js → stPresetSaveEntry
declare var stPresetToggleEntry: (pid: any, i: any) => void; // ../app.js → stPresetToggleEntry
declare var stPresetToggleEntryDetail: (pid: any, i: any) => void; // ../app.js → stPresetToggleEntryDetail
declare var streamFollowActive: () => boolean; // ../js/app_picker.js → streamFollowActive（根别名）
declare var streamFollowBegin: (log: any) => void; // ../js/app_picker.js → streamFollowBegin（根别名）
declare var streamFollowCanFollow: (log: any) => boolean; // ../js/app_picker.js → streamFollowCanFollow（根别名）
declare var streamFollowEnd: () => void; // ../js/app_picker.js → streamFollowEnd（根别名）
declare var streamFollowMarkProgrammatic: (log: any) => void; // ../js/app_picker.js → streamFollowMarkProgrammatic（根别名）
declare var streamFollowObserveScroll: (log: any) => void; // ../js/app_picker.js → streamFollowObserveScroll（根别名）
declare var streamFollowResume: (log: any) => void; // ../js/app_picker.js → streamFollowResume（根别名）
declare var streamRenderFinalize: (el: any, raw: any, suffix: any) => void; // ../js/app_picker.js → streamRenderFinalize（根别名）
declare var streamRenderIncremental: (el: any, raw: any) => void; // ../js/app_picker.js → streamRenderIncremental（根别名）
declare var stRegexFilter: () => void; // ../js/app_lore.js → stRegexFilter
declare var stRegexMgr: () => void; // ../js/app_lore.js → stRegexMgr
declare var stRegexReset: (pid: any) => Promise<void>; // ../js/app_lore.js → stRegexReset
declare var stRegexToggle: (pid: any, i: any) => void; // ../js/app_lore.js → stRegexToggle
declare var studyCancelImport: () => void; // ../js/app_study.js → studyCancelImport
declare var studyCancelPreview: () => void; // ../js/app_study.js → studyCancelPreview
declare var studyCiteStep: (delta: any) => void; // ../js/app_study.js → studyCiteStep
declare var studyCloseCite: () => void; // ../js/app_study.js → studyCloseCite
declare var studyConfirmExtract: () => void; // ../js/app_study.js → studyConfirmExtract
declare var studyContinueRemaining: () => void; // ../js/app_study.js → studyContinueRemaining
declare var studyCopyPlan: () => void; // ../js/app_study.js → studyCopyPlan
declare var studyCoReadPick: (index: any) => void; // ../js/app_study.js → studyCoReadPick
declare var studyCoursesFocus: () => void; // ../js/app_study.js → studyCoursesFocus
declare var studyCrewCancel: () => void; // ../js/app_study.js → studyCrewCancel
declare var studyCrewPick: (role: any, val: any) => void; // ../js/app_study.js → studyCrewPick
declare var studyCrewSave: () => void; // ../js/app_study.js → studyCrewSave
declare var studyCrewStart: () => void; // ../js/app_study.js → studyCrewStart
declare var studyDefer: () => void; // ../js/app_study.js → studyDefer
declare var studyDeferTask: (id: any) => void; // ../js/app_study.js → studyDeferTask
declare var studyDeleteCourse: (id: any) => Promise<void>; // ../js/app_study.js → studyDeleteCourse
declare var studyExample: () => Promise<void>; // ../js/app_study.js → studyExample
declare var studyExplain: () => void; // ../js/app_study.js → studyExplain
declare var studyExportData: () => void; // ../js/app_study.js → studyExportData
declare var studyExtract: () => Promise<void>; // ../js/app_study.js → studyExtract
declare var studyGoalCancel: () => void; // ../js/app_study.js → studyGoalCancel
declare var studyGoalPickType: (t: any) => void; // ../js/app_study.js → studyGoalPickType
declare var studyGoalSave: () => void; // ../js/app_study.js → studyGoalSave
declare var studyGoalStart: () => void; // ../js/app_study.js → studyGoalStart
declare var studyGoPlot: (bookId: any) => void; // ../js/app_study.js → studyGoPlot
declare var studyHabitCheckin: () => void; // ../js/app_study.js → studyHabitCheckin
declare var studyHint: () => void; // ../js/app_study.js → studyHint
declare var studyImportCancel: () => void; // ../js/app_study.js → studyImportCancel
declare var studyImportFile: (ev: any) => Promise<void>; // ../js/app_study.js → studyImportFile
declare var studyImportPickChapter: (v: any) => void; // ../js/app_study.js → studyImportPickChapter
declare var studyImportSave: () => void; // ../js/app_study.js → studyImportSave
declare var studyImportStart: () => void; // ../js/app_study.js → studyImportStart
declare var studyLeaveClassroom: () => void; // ../js/app_study.js → studyLeaveClassroom
declare var studyLeaveReview: () => void; // ../js/app_study.js → studyLeaveReview
declare var studyOpenCite: () => void; // ../js/app_study.js → studyOpenCite
declare var studyOpenLesson: (id: any) => void; // ../js/app_study.js → studyOpenLesson
declare var studyOpenOrigin: () => void; // ../js/app_study.js → studyOpenOrigin
declare var studyP1AcceptPlan: (revision: any) => void; // ../js/app_study_router.js → studyP1AcceptPlan
declare var studyP1AddCard: () => void; // ../js/app_study_router.js → studyP1AddCard
declare var studyP1CardFromWrong: (entryId: any) => void; // ../js/app_study_router.js → studyP1CardFromWrong
declare var studyP1ClearPlan: () => void; // ../js/app_study_router.js → studyP1ClearPlan
declare var studyP1EvaluateFSRS: () => void; // ../js/app_study_router.js → studyP1EvaluateFSRS
declare var studyP1RecoveryStart: () => void; // ../js/app_study_router.js → studyP1RecoveryStart
declare var studyP1RemoveCard: (lessonId: any, cardId: any) => void; // ../js/app_study_router.js → studyP1RemoveCard
declare var studyP1RepairCard: (lessonId: any, cardId: any) => void; // ../js/app_study_router.js → studyP1RepairCard
declare var studyP1Retry: (entryId: any) => void; // ../js/app_study_router.js → studyP1Retry
declare var studyP1SubmitRetry: () => void; // ../js/app_study_router.js → studyP1SubmitRetry
declare var studyP1ToggleFSRS: () => void; // ../js/app_study_router.js → studyP1ToggleFSRS
declare var studyP1VerifyDeck: (deckId: any) => void; // ../js/app_study_router.js → studyP1VerifyDeck
declare var studyPickData: (id: any) => void; // ../js/app_study.js → studyPickData
declare var studyReactivateReview: (lessonId: any, reviewId: any) => void; // ../js/app_study.js → studyReactivateReview
declare var studyReopenTask: (id: any) => void; // ../js/app_study.js → studyReopenTask
declare var studyRestart: () => Promise<void>; // ../js/app_study.js → studyRestart
declare var studyResumeDeferred: (kpId: any, stepId: any) => void; // ../js/app_study.js → studyResumeDeferred
declare var studyResumeRun: () => void; // ../js/app_study.js → studyResumeRun
declare var studyRetrySettlement: (id: any) => Promise<void>; // ../js/app_study.js → studyRetrySettlement
declare var studyReturnAsk: () => void; // ../js/app_study.js → studyReturnAsk
declare var studyReviewAgain: () => void; // ../js/app_study.js → studyReviewAgain
declare var studyReviewFlip: () => void; // ../js/app_study.js → studyReviewFlip
declare var studyReviewGrade: (grade: any) => void; // ../js/app_study.js → studyReviewGrade
declare var studyReviewNext: () => void; // ../js/app_study.js → studyReviewNext
declare var studyReviewSubmit: () => Promise<void>; // ../js/app_study.js → studyReviewSubmit
declare var studyRouteAgree: () => void; // ../js/app_study.js → studyRouteAgree
declare var studyRouteAgreeTomorrow: () => void; // ../js/app_study_router.js → studyRouteAgreeTomorrow
declare var studyRouteCourseGo: (id: any) => void; // ../js/app_study_router.js → studyRouteCourseGo
declare var studyRouteCrewPick: (role: any, val: any) => void; // ../js/app_study_router.js → studyRouteCrewPick
declare var studyRouteCrewSave: () => void; // ../js/app_study_router.js → studyRouteCrewSave
declare var studyRouteDefer: (id: any) => void; // ../js/app_study_router.js → studyRouteDefer
declare var studyRouteDeferReview: (courseId: any, reviewId: any) => void; // ../js/app_study_router.js → studyRouteDeferReview
declare var studyRouteDelete: () => Promise<void>; // ../js/app_study_router.js → studyRouteDelete
declare var studyRouteNewCourse: () => void; // ../js/app_study_router.js → studyRouteNewCourse
declare var studyRouteOpenCourse: (id: any) => void; // ../js/app_study_router.js → studyRouteOpenCourse
declare var studyRoutePause: () => void; // ../js/app_study_router.js → studyRoutePause
declare var studyRouteReopen: (id: any) => void; // ../js/app_study_router.js → studyRouteReopen
declare var studyRouteReopenCourse: () => void; // ../js/app_study_router.js → studyRouteReopenCourse
declare var studyRouteSetFilter: (f: any) => void; // ../js/app_study_router.js → studyRouteSetFilter
declare var studyRouteSetMode: (mode: any) => void; // ../js/app_study_router.js → studyRouteSetMode
declare var studyRouteSetTutor: (id: any) => void; // ../js/app_study_router.js → studyRouteSetTutor
declare var studyRouteShrink: (id: any) => void; // ../js/app_study_router.js → studyRouteShrink
declare var studyRouteTab: (route: any) => void; // ../js/app_study_router.js → studyRouteTab
declare var studyRouteToggleScope: (kpId: any) => void; // ../js/app_study_router.js → studyRouteToggleScope
declare var studySetMode: (mode: any) => void; // ../js/app_study.js → studySetMode
declare var studySetSection: (v: any) => void; // ../js/app_study.js → studySetSection
declare var studyShrinkTask: (id: any) => void; // ../js/app_study.js → studyShrinkTask
declare var studySubmit: () => Promise<void>; // ../js/app_study.js → studySubmit
declare var studyTakeBreak: () => Promise<void>; // ../js/app_study.js → studyTakeBreak
declare var studyTeachbackClose: () => void; // ../js/app_study.js → studyTeachbackClose
declare var studyTeachbackOpen: () => void; // ../js/app_study.js → studyTeachbackOpen
declare var studyTeachbackReset: () => void; // ../js/app_study.js → studyTeachbackReset
declare var studyTeachbackRetell: () => void; // ../js/app_study.js → studyTeachbackRetell
declare var studyTeachbackSubmit: () => Promise<void>; // ../js/app_study.js → studyTeachbackSubmit
declare var studyToggleDof: (mode: any) => void; // ../js/app_study.js → studyToggleDof
declare var studyToggleForecast: () => void; // ../js/app_study.js → studyToggleForecast
declare var studyToggleHbRemind: () => void; // ../js/app_study.js → studyToggleHbRemind
declare var studyToggleHelp: () => void; // ../js/app_study.js → studyToggleHelp
declare var studyToggleKpAlways: () => void; // ../js/app_study.js → studyToggleKpAlways
declare var studyToggleKpMap: () => void; // ../js/app_study.js → studyToggleKpMap
declare var studyToggleReviewChat: () => void; // ../js/app_study.js → studyToggleReviewChat
declare var studyToggleScope: (kpId: any) => void; // ../js/app_study.js → studyToggleScope
declare var studyToggleTools: () => void; // ../js/app_study.js → studyToggleTools
declare var studyTutorPick: (id: any) => void; // ../js/app_study.js → studyTutorPick
declare var swipeMsg: (idx: any, dir: any) => void; // ../js/app_plotline.js → swipeMsg
declare var switchChat: (v: any) => void; // ../js/app_msgmenu.js → switchChat
declare var syncVarReplayForChat: (k: any) => { result: { runId: any; name: any; scope: string; initial: any; vars: any; final: any; steps: { index: number; mid: string; paused: boolean; applied: number; skipped: number; errors: any[]; ops: number; skippedOps: any[]; }[]; applied: number; skipped: number; skippedOps: ({ index: number; mid: string; reason: string; error: any; } | { index: number; mid: string; opIndex: number; reason: any; path: any; })[]; errors: { index: number; mid: string; error: any; }[]; ignored: { index: number; mid: string; reason: string; }[]; }; scope: any; vars: any; before: any; changed: boolean; diff: { changes: { path: any; before: any; after: any; kind: string; }[]; changed: number; added: number; removed: number; modified: number; }; } | { result: { runId: any; name: any; scope: string; initial: any; vars: any; final: any; steps: { index: number; mid: string; paused: boolean; applied: number; skipped: number; errors: any[]; ops: number; skippedOps: any[]; }[]; applied: number; skipped: number; skippedOps: ({ index: number; mid: string; reason: string; error: any; } | { index: number; mid: string; opIndex: number; reason: any; path: any; })[]; errors: { index: number; mid: string; error: any; }[]; ignored: { index: number; mid: string; reason: string; }[]; }; vars: any; changed: true; }; // ../js/app_character.js → syncVarReplayForChat
declare var taCount: (taId: any, cntId: any, max: any) => void; // ../js/app_saves.js → taCount
declare var taskForm: () => void; // ../js/app_lore.js → taskForm
declare var testConn: () => Promise<void>; // ../js/app_prefs.js → testConn
declare var TheaterFaceUI: typeof import("../js/app_theater_face"); // ../js/app_theater_face.js → TheaterFaceUI
declare var TheaterLightUI: typeof import("../js/app_theater_light"); // ../js/app_theater_light.js → TheaterLightUI
declare var toggleAiLog: () => void; // ../js/app_ailog.js → toggleAiLog
declare var toggleAilogInject: () => void; // ../js/app_ailog.js → toggleAilogInject
declare var toggleAmbient: () => void; // ../js/app_chat_settings.js → toggleAmbient
declare var toggleAtMenu: (ev: any) => void; // ../js/app_plotline.js → toggleAtMenu
declare var toggleAutoGroup: () => void; // ../js/app_group.js → toggleAutoGroup
declare var toggleCE: () => void; // ../js/app_chat_settings.js → toggleCE
declare var toggleChatPin: (runId: any, name: any) => void; // ../js/app_ui.js → toggleChatPin
declare var toggleChatSearch: (force: any) => void; // ../js/app_prefs.js → toggleChatSearch
declare var toggleCT: () => void; // ../js/app_chat_settings.js → toggleCT
declare var toggleCtxLore: (ev: any) => void; // ../js/app_chat_hud.js → toggleCtxLore
declare var toggleDiagLog: (on: any) => void; // ../js/app_diag.js → toggleDiagLog
declare var toggleDirectorMode: () => void; // ../js/app_chat_settings.js → toggleDirectorMode
declare var toggleDirectorModeRp: (el: any) => void; // ../app.js → toggleDirectorModeRp
declare var toggleDrawer: (on: any) => void; // ../js/app_picker.js → toggleDrawer
declare var toggleEventPerm: (id: any) => void; // ../js/app_memory.js → toggleEventPerm
declare var toggleFactPin: (id: any) => void; // ../js/app_memory.js → toggleFactPin
declare var toggleFavUI: () => void; // ../js/app_character.js → toggleFavUI
declare var toggleGroupHandRaise: () => void; // ../js/app_group.js → toggleGroupHandRaise
declare var toggleGroupHostMode: () => void; // ../js/app_group.js → toggleGroupHostMode
declare var toggleLikeUI: () => void; // ../js/app_character.js → toggleLikeUI
declare var toggleLK: () => void; // ../js/app_chat_settings.js → toggleLK
declare var toggleMemHits: (idx: any) => void; // ../js/app_prefs.js → toggleMemHits
declare var toggleMemPause: () => void; // ../js/app_memory.js → toggleMemPause
declare var toggleMute: (n: any) => void; // ../js/app_group.js → toggleMute
declare var toggleNarr: () => void; // ../js/app_plotline.js → toggleNarr
declare var togglePushStory: (ev: any) => Promise<void>; // ../js/app_plotline.js → togglePushStory
declare var toggleRD: () => void; // ../js/app_chat_settings.js → toggleRD
declare var toggleSavesView: () => void; // ../js/app_saves.js → toggleSavesView
declare var toggleScenario: (id: any) => void; // ../js/app_chapter.js → toggleScenario
declare var toggleScenePlay: (ev: any) => void; // ../js/app_plotline.js → toggleScenePlay
declare var toggleSoulMode: () => void; // ../js/app_chat_settings.js → toggleSoulMode
declare var toggleTools: (ev: any, idx: any) => void; // ../js/app_msgmenu.js → toggleTools
declare var tokCount: (inputId: any, outId: any) => void; // ../js/app_lore.js → tokCount
declare var travBranchBack: () => void; // ../js/app_character.js → travBranchBack
declare var travBranchRecordSubmit: () => void; // ../js/app_character.js → travBranchRecordSubmit
declare var travBranchReview: (formMsg: any) => void; // ../js/app_character.js → travBranchReview
declare var travBranchSwitchRewrite: () => void; // ../js/app_character.js → travBranchSwitchRewrite
declare var travDelImport: (id: any) => Promise<void>; // ../app.js → travDelImport
declare var travDelSession: (id: any) => Promise<void>; // ../app.js → travDelSession
declare var travEnd: () => Promise<void>; // ../app.js → travEnd
declare var travEventPick: (i: any) => void; // ../app.js → travEventPick
declare var travEventSearch: (runId: any) => void; // ../app.js → travEventSearch
declare var travIdentityView: () => void; // ../app.js → travIdentityView
declare var travImport: () => void; // ../app.js → travImport
declare var travImportFile: (inp: any) => Promise<void>; // ../app.js → travImportFile
declare var travMode: (m: any) => void; // ../app.js → travMode
declare var travOpeningCall: (c: any, m: any, t: any, onToken: any) => Promise<any>; // ../js/app_prefs.js → travOpeningCall
declare var travPartyRemove: (ix: any) => Promise<void>; // ../app.js → travPartyRemove
declare var travPartyTalk: (ix: any, d: any) => void; // ../app.js → travPartyTalk
declare var travPartyView: () => void; // ../app.js → travPartyView
declare var travRegexEditor: () => void; // ../js/app_lore.js → travRegexEditor
declare var travResume: (id: any) => void; // ../app.js → travResume
declare var travUseItem: (ix: any) => void; // ../app.js → travUseItem
declare var travVisionFile: (inp: any) => Promise<void>; // ../app.js → travVisionFile
declare var travVisionGen: () => Promise<void>; // ../app.js → travVisionGen
declare var travVisionImport: () => void; // ../app.js → travVisionImport
declare var travVisionPick: () => void; // ../app.js → travVisionPick
declare var travVisionSetup: (dataUrl: any) => void; // ../app.js → travVisionSetup
declare var travWorldActionSubmit: () => { ok: boolean; accepted: boolean; applied: boolean; duplicate: boolean; violations: any[]; messages: any[]; reasonCode: string; action: any; state: any; branch: any; world: any; branchBecameActive: boolean; logEntry: any; changes: any[]; eventChanges: any[]; ruleConflicts: any[]; stage: string; source: string; error: string; } | { ok: boolean; accepted: boolean; applied: boolean; duplicate: boolean; violations: any[]; messages: any[]; changes: any[]; eventChanges: any[]; ruleConflicts: any[]; action: any; world: any; state: any; branch: any; branchBecameActive: boolean; logEntry: any; maxDepth: number; maxInvalidated: number; error: string; reasonCode: string; } | { ok: false; accepted: false; applied: false; duplicate: false; stage: string; violations: any[]; messages: any[]; } | { ok: false; accepted: false; applied: false; stage: string; violations: any[]; messages: any[]; duplicate?: undefined; }; // ../js/app_character.js → travWorldActionSubmit
declare var travWorldComplete: (kind: any, id: any) => void; // ../app.js → travWorldComplete
declare var travWorldCompleteGen: (kind: any, id: any) => Promise<void>; // ../js/app_shelf.js → travWorldCompleteGen
declare var travWorldCompleteSave: () => void; // ../app.js → travWorldCompleteSave
declare var travWorldKnowledgeSubmit: () => { ok: boolean; added: number; updated: number; rejected: number; applied: number; world: any; changes: any[]; report: any; error: string; }; // ../js/app_character.js → travWorldKnowledgeSubmit
declare var travWorldTickAdvance: (days: any) => { ok: boolean; world: any; changes: any[]; report: any; mode: string; invalidation: any; branch: any; branchSync: any; error: string; }; // ../js/app_character.js → travWorldTickAdvance
declare var travWsEditor: () => void; // ../app.js → travWsEditor
declare var travWsSave: () => void; // ../app.js → travWsSave
declare var ttsChunkText: (text: any, max: any) => string[]; // ../js/app_tts.js → ttsChunkText
declare var ttsDialogText: (text: any) => string; // ../js/app_tts.js → ttsDialogText
declare var ttsEstDur: (text: any) => number; // ../js/app_tts.js → ttsEstDur
declare var ttsKey: (idx: any) => string; // ../js/app_tts.js → ttsKey
declare var ttsMsg: (idx: any) => Promise<void>; // ../js/app_tts.js → ttsMsg
declare var twFinish: () => void; // ../js/app_prefs.js → twFinish
declare var uiConfirm: (title: any, bodyHtml: any, okLabel: any, opts: any) => Promise<any>; // ../js/app_saves.js → uiConfirm
declare var uiMessage: (title: any, bodyHtml: any) => Promise<any>; // ../js/app_saves.js → uiMessage
declare var uiPrompt: (title: any, bodyHtml: any, value: any, opts: any) => Promise<any>; // ../js/app_saves.js → uiPrompt
declare var unmountModal: (el: any, keep: any) => void; // ../js/app_core.js → unmountModal
declare var upCardDel: (id: any, title: any) => Promise<void>; // ../js/app_reader.js → upCardDel
declare var upCardDistill: (id: any) => void; // ../js/app_reader.js → upCardDistill
declare var uploadShelfHTML: () => string; // ../js/app_reader.js → uploadShelfHTML
declare var uploadWallpaperUI: (input: any) => void; // ../js/app_chat_core.js → uploadWallpaperUI
declare var upShelfDistill: () => void; // ../js/app_reader.js → upShelfDistill
declare var upShelfFile: (inp: any) => void; // ../js/app_reader.js → upShelfFile
declare var upShelfKeep: () => void; // ../js/app_reader.js → upShelfKeep
declare var varReplayCompare: (runId: any, name: any, from: any, to: any) => void; // ../js/app_character.js → varReplayCompare
declare var varReplayRound: (runId: any, name: any, round: any) => void; // ../js/app_character.js → varReplayRound
declare var vibeGen: (shuffle: any) => Promise<void>; // ../app.js → vibeGen
declare var vibeSave: (silent: any) => string; // ../app.js → vibeSave
declare var vibeToManual: () => void; // ../app.js → vibeToManual
declare var viewAOut: (name: any, id: any) => void; // ../app.js → viewAOut
declare var viewCardSource: (runId: any, name: any) => void; // ../js/app_character.js → viewCardSource
declare var viewImgFull: (src: any) => void; // ../js/app_rundata.js → viewImgFull
declare var voiceBubbleHTML: (idx: any, m: any) => string; // ../js/app_tts.js → voiceBubbleHTML
declare var wallOptUI: () => void; // ../js/app_chat_core.js → wallOptUI
declare var wallpaperEditor: (storeId: any) => void; // ../js/app_chat_core.js → wallpaperEditor
declare var wcClearSearch: () => void; // ../js/app_rundata.js → wcClearSearch
declare var wipeAll: () => Promise<void>; // ../app.js → wipeAll
declare var wireDiceRoll: () => void; // ../js/app_plotline.js → wireDiceRoll
declare var worldlineCompare: (id: any) => void; // ../js/app_saves.js → worldlineCompare
declare var writerAbandon: (id: any) => Promise<void>; // ../js/app_prefs.js → writerAbandon
declare var writerChat: (id: any) => void; // ../app.js → writerChat
declare var writerDelCustom: (id: any) => Promise<void>; // ../js/app_prefs.js → writerDelCustom
declare var wsAddPlace: () => void; // ../js/app_chat_hud.js → wsAddPlace
declare var wsAdjustTime: (min: any) => void; // ../js/app_chat_hud.js → wsAdjustTime
declare var wsAdjustTimePrompt: () => Promise<void>; // ../js/app_chat_settings.js → wsAdjustTimePrompt
declare var wsMoveTo: (name: any) => void; // ../js/app_chat_hud.js → wsMoveTo
declare var wsSetChapter: () => void; // ../js/app_chat_hud.js → wsSetChapter
declare var wsSetPlacePrompt: () => Promise<void>; // ../js/app_chat_settings.js → wsSetPlacePrompt
declare var wsSetWeather: () => void; // ../js/app_chat_hud.js → wsSetWeather
declare var ZoneStore: typeof import("../rp/zonestore").ZoneStore; // ../rp/zonestore.js → ZoneStore

/* window.X 读取的全局脚本顶层 var（var 即 window 属性；let/const 不是，故不收录） */
interface Window {
  __aiLogHook: typeof __aiLogHook; // window.__aiLogHook (../rp/ailog.js)
  __apiHdr: typeof __apiHdr; // window.__apiHdr (../rp/chat.js)
  __asrMO: typeof __asrMO; // window.__asrMO (../js/app_tts.js)
  __autoGroup: typeof __autoGroup; // window.__autoGroup (../js/app_plotline.js)
  __barSamplerId: typeof __barSamplerId; // window.__barSamplerId (../js/app_picker.js)
  __barsRevealTs: typeof __barsRevealTs; // window.__barsRevealTs (../js/app_msgmenu.js)
  __BG_FROM_UPLOAD__: typeof __BG_FROM_UPLOAD__; // window.__BG_FROM_UPLOAD__ (../js/app_ui.js)
  __bodyRerollBusy: typeof __bodyRerollBusy; // window.__bodyRerollBusy (../app.js)
  __chatbarRO: typeof __chatbarRO; // window.__chatbarRO (../js/app_picker.js)
  __chatEnterResetBars: typeof __chatEnterResetBars; // window.__chatEnterResetBars (../js/app_prefs.js)
  __chatEnterT: typeof __chatEnterT; // window.__chatEnterT (../js/app_chat_core.js)
  __ctxLoreTimer: typeof __ctxLoreTimer; // window.__ctxLoreTimer (../js/app_chat_hud.js)
  __forceBottomUntil: typeof __forceBottomUntil; // window.__forceBottomUntil (../js/app_prefs.js)
  __freshImgs: typeof __freshImgs; // window.__freshImgs (../js/app_ui.js)
  __galleryArtRaw: typeof __galleryArtRaw; // window.__galleryArtRaw (../js/app_gallery.js)
  __greetCtx: typeof __greetCtx; // window.__greetCtx (../js/app_chat_core.js)
  __greetSeq: typeof __greetSeq; // window.__greetSeq (../js/app_chat_core.js)
  __hostAutoState: typeof __hostAutoState; // window.__hostAutoState (../js/app_plotline.js)
  __IMG_SEED__: typeof __IMG_SEED__; // window.__IMG_SEED__ (../rp/llm_roles.js)
  __immKeysBound: typeof __immKeysBound; // window.__immKeysBound (../js/app_picker.js)
  __immRestoringUntil: typeof __immRestoringUntil; // window.__immRestoringUntil (../js/app_picker.js)
  __importFlowGrants: typeof __importFlowGrants; // window.__importFlowGrants (../app.js)
  __isStreaming: typeof __isStreaming; // window.__isStreaming (../js/app_ui.js)
  __LAST_PROMPT__: typeof __LAST_PROMPT__; // window.__LAST_PROMPT__ (../js/app_chat_settings.js)
  __meFreshNav: typeof __meFreshNav; // window.__meFreshNav (../app.js)
  __onEmotionChange: typeof __onEmotionChange; // window.__onEmotionChange (../rp/emotion.js)
  __onFspkPending: typeof __onFspkPending; // window.__onFspkPending (../rp/lazy.js)
  __openLive: typeof __openLive; // window.__openLive (../js/app_prefs.js)
  __opensheetEsc: typeof __opensheetEsc; // window.__opensheetEsc (../js/app_character.js)
  __opensheetEscBound: typeof __opensheetEscBound; // window.__opensheetEscBound (../js/app_character.js)
  __PENDING_UPLOAD__: typeof __PENDING_UPLOAD__; // window.__PENDING_UPLOAD__ (../rp/commands.js)
  __pendingOpening: typeof __pendingOpening; // window.__pendingOpening (../js/app_chat_core.js)
  __peSnap: typeof __peSnap; // window.__peSnap (../js/app_prefs.js)
  __plotPick: typeof __plotPick; // window.__plotPick (../js/app_plotline.js)
  __plWorldTickRefresh: typeof __plWorldTickRefresh; // window.__plWorldTickRefresh (../js/app_character.js)
  __qcfgResumeDraft: typeof __qcfgResumeDraft; // window.__qcfgResumeDraft (../js/app_quickcfg.js)
  __regenOpeningBusy: typeof __regenOpeningBusy; // window.__regenOpeningBusy (../js/app_prefs.js)
  __sceneAutoAbort: typeof __sceneAutoAbort; // window.__sceneAutoAbort (../js/app_rundata.js)
  __sceneAutoPending: typeof __sceneAutoPending; // window.__sceneAutoPending (../js/app_rundata.js)
  __sceneAutoSeq: typeof __sceneAutoSeq; // window.__sceneAutoSeq (../js/app_rundata.js)
  __scrollKeepBegin: typeof __scrollKeepBegin; // window.__scrollKeepBegin (../js/app_study.js)
  __scrollKeepEnd: typeof __scrollKeepEnd; // window.__scrollKeepEnd (../js/app_study.js)
  __scrollKeepReset: typeof __scrollKeepReset; // window.__scrollKeepReset (../js/app_core.js)
  __searchUnfold: typeof __searchUnfold; // window.__searchUnfold (../js/app_prefs.js)
  __showBars: typeof __showBars; // window.__showBars (../js/app_picker.js)
  __stRegSearch: typeof __stRegSearch; // window.__stRegSearch (../js/app_lore.js)
  __studyDraft: typeof __studyDraft; // window.__studyDraft (../js/app_study.js)
  __studyRefreshShelf: typeof __studyRefreshShelf; // window.__studyRefreshShelf (../js/app_study.js)
  __theaterChooser: typeof __theaterChooser; // window.__theaterChooser (../js/app_chat_settings.js)
  __theaterOpenFor: typeof __theaterOpenFor; // window.__theaterOpenFor (../js/app_chat_settings.js)
  __theaterScroll: typeof __theaterScroll; // window.__theaterScroll (../js/app_chat_settings.js)
  __travAutoNext: typeof __travAutoNext; // window.__travAutoNext (../js/app_plotline.js)
  __travAutoState: typeof __travAutoState; // window.__travAutoState (../js/app_plotline.js)
  __UP_PICK__: typeof __UP_PICK__; // window.__UP_PICK__ (../js/app_reader.js)
  __UP_SAVE_P__: typeof __UP_SAVE_P__; // window.__UP_SAVE_P__ (../js/app_reader.js)
  __UP_SAVED__: typeof __UP_SAVED__; // window.__UP_SAVED__ (../js/app_reader.js)
  __wbGenBusy: typeof __wbGenBusy; // window.__wbGenBusy (../js/app_shelf.js)
  __wipeAllData: typeof __wipeAllData; // window.__wipeAllData (../app.js)
  __writerBusy: typeof __writerBusy; // window.__writerBusy (../js/app_prefs.js)
  _gapfillDraft: typeof _gapfillDraft; // window._gapfillDraft (../app.js)
  _golden: typeof _golden; // window._golden (../app.js)
  _partyMain: typeof _partyMain; // window._partyMain (../app.js)
  _plotlineCtx: typeof _plotlineCtx; // window._plotlineCtx (../js/app_character.js)
  _plSoul: typeof _plSoul; // window._plSoul (../js/app_character.js)
  _visionDataUrl: typeof _visionDataUrl; // window._visionDataUrl (../app.js)
  asrB64ToBlob: typeof asrB64ToBlob; // window.asrB64ToBlob (../js/app_tts.js)
  asrCfg: typeof asrCfg; // window.asrCfg (../js/app_tts.js)
  asrCloudTranscribe: typeof asrCloudTranscribe; // window.asrCloudTranscribe (../js/app_tts.js)
  asrHandleWav: typeof asrHandleWav; // window.asrHandleWav (../js/app_tts.js)
  asrMicClick: typeof asrMicClick; // window.asrMicClick (../js/app_tts.js)
  asrMountMic: typeof asrMountMic; // window.asrMountMic (../js/app_tts.js)
  asrNoEngineHint: typeof asrNoEngineHint; // window.asrNoEngineHint (../js/app_tts.js)
  asrProbe: typeof asrProbe; // window.asrProbe (../js/app_tts.js)
  asrProbeSentence: typeof asrProbeSentence; // window.asrProbeSentence (../js/app_tts.js)
  asrResolveEngine: typeof asrResolveEngine; // window.asrResolveEngine (../js/app_tts.js)
  asrStripTags: typeof asrStripTags; // window.asrStripTags (../js/app_tts.js)
  asstLogoBind: typeof asstLogoBind; // window.asstLogoBind (../js/app_chat_settings.js)
  asstLogoState: typeof asstLogoState; // window.asstLogoState (../icons.js)
  backupUiCardHTML: typeof backupUiCardHTML; // window.backupUiCardHTML (../rp/lazy.js)
  backupUiOpen: typeof backupUiOpen; // window.backupUiOpen (../rp/lazy.js)
  bgmAssistantMount: typeof bgmAssistantMount; // window.bgmAssistantMount (../js/app_chat_settings.js)
  capChatImgs: typeof capChatImgs; // window.capChatImgs (../js/app_rundata.js)
  CHAR_PLOTS: typeof CHAR_PLOTS; // window.CHAR_PLOTS (../rp/lazy.js)
  closeAnimated: typeof closeAnimated; // window.closeAnimated (../js/app_core.js)
  closeGiftSheet: typeof closeGiftSheet; // window.closeGiftSheet (../js/app_plotline.js)
  delMsg: typeof delMsg; // window.delMsg (../js/app_foreshadow.js)
  distillBackToPackages: typeof distillBackToPackages; // window.distillBackToPackages (../rp/distill_ui.js)
  fmtDur: typeof fmtDur; // window.fmtDur (../js/app_tts.js)
  FSPK_ENTRY: typeof FSPK_ENTRY; // window.FSPK_ENTRY (../rp/lazy.js)
  fspkImportBarHTML: typeof fspkImportBarHTML; // window.fspkImportBarHTML (../rp/lazy.js)
  goldenOpening: typeof goldenOpening; // window.goldenOpening (../app.js)
  mountModal: typeof mountModal; // window.mountModal (../js/app_core.js)
  ND_LS_QUOTA_BYTES: typeof ND_LS_QUOTA_BYTES; // window.ND_LS_QUOTA_BYTES (../app.js)
  ND_QUOTA_BYTES: typeof ND_QUOTA_BYTES; // window.ND_QUOTA_BYTES (../app.js)
  openAnimated: typeof openAnimated; // window.openAnimated (../js/app_core.js)
  openAssistant: typeof openAssistant; // window.openAssistant (../js/app_chat_settings.js)
  openPCommentsQuick: typeof openPCommentsQuick; // window.openPCommentsQuick (../js/app_chat_settings.js)
  refreshPlotHud: typeof refreshPlotHud; // window.refreshPlotHud (../js/app_plotline.js)
  relationArchiveBack: typeof relationArchiveBack; // window.relationArchiveBack (../js/app_relation.js)
  RP_ADULT: typeof RP_ADULT; // window.RP_ADULT (../rp/chat.js)
  RP_BACKUP_AUTO: typeof RP_BACKUP_AUTO; // window.RP_BACKUP_AUTO (../rp/lazy.js)
  RP_BACKUP_UI: typeof RP_BACKUP_UI; // window.RP_BACKUP_UI (../rp/lazy.js)
  RP_COMPONENTS: typeof RP_COMPONENTS; // window.RP_COMPONENTS (../rp/prompt.js)
  RP_DISTILL_BUILTIN: typeof RP_DISTILL_BUILTIN; // window.RP_DISTILL_BUILTIN (../rp/distill_ui.js)
  RP_MEMORYSLOTS: typeof RP_MEMORYSLOTS; // window.RP_MEMORYSLOTS (../rp/prompt.js)
  RP_PCOMMENTS: typeof RP_PCOMMENTS; // window.RP_PCOMMENTS (../rp/prompt.js)
  RP_PRESET_BUILTINS: typeof RP_PRESET_BUILTINS; // window.RP_PRESET_BUILTINS (../rp/preset_zhongshengxiang.js)
  rpTip: typeof rpTip; // window.rpTip (../js/app_prefs.js)
  scrollChatToBottom: typeof scrollChatToBottom; // window.scrollChatToBottom (../js/app_picker.js)
  sendAssistant: typeof sendAssistant; // window.sendAssistant (../js/app_chat_settings.js)
  sendChatText: typeof sendChatText; // window.sendChatText (../js/app_plotline.js)
  showPrefPanel: typeof showPrefPanel; // window.showPrefPanel (../js/app_prefrank.js)
  shrinkImgForStore: typeof shrinkImgForStore; // window.shrinkImgForStore (../js/app_rundata.js)
  stRegexFilter: typeof stRegexFilter; // window.stRegexFilter (../js/app_lore.js)
  studyHint: typeof studyHint; // window.studyHint (../js/app_study.js)
  studyImportStart: typeof studyImportStart; // window.studyImportStart (../js/app_study_router.js)
  toggleGroupHandRaise: typeof toggleGroupHandRaise; // window.toggleGroupHandRaise (../js/app_group.js)
  travBranchBack: typeof travBranchBack; // window.travBranchBack (../js/app_character.js)
  travBranchRecordSubmit: typeof travBranchRecordSubmit; // window.travBranchRecordSubmit (../js/app_character.js)
  travBranchReview: typeof travBranchReview; // window.travBranchReview (../js/app_character.js)
  travBranchSwitchRewrite: typeof travBranchSwitchRewrite; // window.travBranchSwitchRewrite (../js/app_character.js)
  travOpeningCall: typeof travOpeningCall; // window.travOpeningCall (../js/app_prefs.js)
  travWorldActionSubmit: typeof travWorldActionSubmit; // window.travWorldActionSubmit (../js/app_character.js)
  travWorldKnowledgeSubmit: typeof travWorldKnowledgeSubmit; // window.travWorldKnowledgeSubmit (../js/app_character.js)
  travWorldTickAdvance: typeof travWorldTickAdvance; // window.travWorldTickAdvance (../js/app_character.js)
  ttsChunkText: typeof ttsChunkText; // window.ttsChunkText (../js/app_tts.js)
  ttsDialogText: typeof ttsDialogText; // window.ttsDialogText (../js/app_tts.js)
  ttsEstDur: typeof ttsEstDur; // window.ttsEstDur (../js/app_tts.js)
  ttsKey: typeof ttsKey; // window.ttsKey (../js/app_tts.js)
  twFinish: typeof twFinish; // window.twFinish (../js/app_prefs.js)
  uiConfirm: typeof uiConfirm; // window.uiConfirm (../rp/llm_roles.js)
  unmountModal: typeof unmountModal; // window.unmountModal (../js/app_core.js)
}
