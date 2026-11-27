export const state = {
  isSidebarOpen: false,
  activeTool: null, // "css-inspector", "live-text-editor", etc.
  sidebarEl: null,
  drawerEl: null,
  shadowRoot: null,
  hostDiv: null,
  hostEl: null,
  toastEl: null,
  sidebarVisible: false,
  sidebarPosition: "right",

  // Teardown callbacks registered by the active tool (see registerCleanup).
  toolCleanups: [],
  customStyleElement: null,
  paletteReturnFocus: null,
  eyeDropperOpen: false,

  // Tool specific state
  hoverEl: null,
  highlightOverlay: null,
  originalStyles: new WeakMap(),
  originalText: new WeakMap(),
  selectedElementForCss: null,
  activeInspectorTab: "all",
  outlinerColor: "rgba(94, 234, 212, 0.65)",

  // Responsive Viewer
  hoverFrozenAt: null,
  activeListeners: [], activeIFrames: [],
  deviceList: [],

  // Ruler
  rulerCanvas: null,

  disabledStyles: new WeakMap(),
  disabledStyleValues: new WeakMap(),

  // Font Changer: original page body font, restored on deactivate
  originalBodyFont: undefined,

  // Move Element: original inline transform per element (for accurate reset)
  moveOriginalTransforms: new WeakMap(),
  selectedElementForMove: null,

  // Undo stacks for various tools
  undoStacks: {
    textEdits: [],
    deletedElements: [],
    movedElements: [],
    swappedImages: []
  }
};

