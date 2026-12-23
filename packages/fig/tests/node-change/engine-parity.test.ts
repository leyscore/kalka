import { describe, expect, test } from 'bun:test'

import { nodeChangeToProps } from '#fig/node-change/index'
import { encodePathCommandsBlob } from '#fig/node-change/path/commands'
import { encodeVectorNetworkBlob } from '#fig/node-change/vector/network'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { engineMismatches } from '../helpers/engine-parity'
import { figArchiveOf, readFixtureBytes } from '../helpers/fig-fixtures'

const guid = (localID: number) => ({ sessionID: 1, localID })
const kalka = (key: string, value: string) => ({ pluginID: 'kalka', key, value })

/** Where the engine's answer, read as JSON or from the graph store, differs from JavaScript. */
const bothMismatches = (file: Uint8Array) => [
  ...engineMismatches(file),
  ...engineMismatches(file, 20, 'store')
]

/** Texts whose line height is read as set, by its mark, or from the saved lines without it. */
const ONE_LINE = {
  firstCharacter: 0,
  endCharacter: 2,
  position: { x: 0, y: 44 },
  width: 60,
  lineY: 0,
  lineHeight: 59,
  lineAscent: 44
}
const SET_HEIGHTS: Array<NodeChange['lineHeight']> = [
  undefined,
  { value: 48, units: 'PIXELS' },
  { value: 1.5, units: 'RAW' },
  { value: 100, units: 'PERCENT' },
  { value: 120, units: 'PERCENT' }
]
const LINE_HEIGHTS = SET_HEIGHTS.flatMap((lineHeight, index) =>
  [0, 1, 2, 3].map((variant): NodeChange => ({
    guid: guid(5000 + index * 4 + variant),
    type: 'TEXT',
    fontSize: 44,
    lineHeight,
    textData: { characters: 'Hi' },
    ...(variant % 2 && { pluginData: [kalka('lineHeight', 'AS_SET')] }),
    ...(variant > 1 && {
      derivedTextData: { layoutSize: { x: 60, y: 59 }, baselines: [ONE_LINE] }
    })
  }))
)

/** Records that reach the branches the fixtures may not: one of each kind of edge case. */
const RECORDS: NodeChange[] = [
  { guid: guid(1), type: 'DOCUMENT', name: 'Document' },
  ...LINE_HEIGHTS,
  {
    guid: guid(2),
    type: 'CANVAS',
    name: 'Page',
    guides: [
      { axis: 'X', offset: 10, guid: guid(90) },
      { axis: 'Y', offset: 20 },
      { axis: 'X', offset: Number.NaN }
    ]
  },
  {
    guid: guid(3),
    type: 'FRAME',
    stackMode: 'GRID',
    gridColumnGap: -4,
    gridRowGap: 8,
    gridColumns: {
      entries: [
        { id: guid(11), position: '!' },
        { id: guid(10), position: ' ' }
      ]
    },
    gridColumnsSizing: {
      entries: [
        { id: guid(10), trackSize: { maxSizing: { type: 'FIXED', value: 40 } } },
        { id: guid(11), trackSize: { minSizing: { type: 'HUG' } } }
      ]
    },
    gridRows: { entries: [{ id: guid(20), position: ' ' }] },
    gridChildHorizontalAlign: 'CENTER',
    fillPaints: [{ type: 'SOLID', visible: true }]
  },
  {
    guid: guid(95),
    type: 'LINE',
    size: { x: 100, y: 0 },
    transform: { m00: 0, m01: 1, m02: 10, m10: 1, m11: 0, m12: 20 }
  },
  {
    guid: guid(4),
    type: 'FRAME',
    resizeToFit: true,
    transform: { m00: -0.5, m01: 0.866, m02: 30, m10: 0.866, m11: 0.5, m12: 40 },
    size: { x: 80, y: 20 }
  },
  {
    guid: guid(5),
    type: 'FRAME',
    stackMode: 'HORIZONTAL',
    stackCounterSpacing: Number.NaN,
    stackSpacing: 6,
    stackPadding: 3,
    stackPaddingRight: 9,
    stackCounterSizing: 'RESIZE_TO_FIT',
    strokePaints: [{ type: 'SOLID', visible: true }],
    frameMaskDisabled: false,
    minSize: { value: { x: 10, y: 0 } },
    maxSize: { value: { x: Number.POSITIVE_INFINITY, y: 300 } },
    pluginData: [kalka('layoutDirection', 'RTL')]
  },
  { guid: guid(6), type: 'BOOLEAN_OPERATION', booleanOperation: 'XOR', mask: true },
  {
    guid: guid(7),
    type: 'FRAME',
    componentPropDefs: [{ type: 'VARIANT' }],
    cornerRadius: 4,
    rectangleTopLeftCornerRadius: 12,
    strokeWeight: Number.NaN,
    opacity: Number.POSITIVE_INFINITY
  },
  {
    guid: guid(8),
    type: 'FRAME',
    pluginData: [kalka('nodeType', 'COMPONENT_SET'), kalka('layoutDirection', 'SIDEWAYS')],
    maskType: 'OUTLINE',
    styleType: 'FILL',
    horizontalConstraint: 'SCALE'
  },
  {
    guid: guid(9),
    type: 'REGULAR_POLYGON',
    layoutGrids: [{ type: 'STRETCH', axis: 'X', numSections: 3, gutterSize: 20 }]
  },
  {
    guid: guid(10),
    type: 'FRAME',
    parentIndex: { guid: guid(2), position: 'a' },
    pluginData: [
      kalka('htmlTag', 'section'),
      kalka('htmlClasses', '["card  md:px-4", "card", "bad\\"one", "w-1/2"]'),
      kalka('keptHTML', '[{"html":"<script></script>","after":null,"inHead":true,"x":1}]'),
      kalka('style', '{"width":"50%","width":"60%","__proto__":"x"}'),
      kalka(
        'shader',
        '{"preset":"warp","colors":[{"r":1,"g":0,"b":0,"a":1}],"speed":0.5,"params":{"a":0.2}}'
      ),
      kalka('librarySource', '{"identity":{"libraryId":"l","assetKey":"k","revisionId":"r"}}'),
      kalka('exportSettings', '[{"scale":5000,"format":"webp"}]'),
      { pluginID: 'open-pencil', key: 'note', value: 'old id' },
      { pluginID: 'open-pencil', key: 'note', value: 'old id' },
      { pluginID: 'other', key: 'note' }
    ],
    pluginRelaunchData: [
      { pluginID: 'other', command: 'open', message: 'Open', isDeleted: false },
      { pluginID: 'other', command: 'open', message: 'Open', isDeleted: false }
    ],
    developerRelatedLinks: [
      { linkName: 'Storybook', linkUrl: 'https://example.com/story' },
      { linkUrl: 'HTTPS:example.com' },
      { linkName: 'Mail', linkUrl: 'mailto:a@b.c' },
      { linkName: 'Broken', linkUrl: 'https://exa mple.com' }
    ],
    exportSettings: [{ imageType: 'PNG', constraint: { type: 'CONTENT_SCALE', value: 2 } }]
  },
  {
    guid: guid(11),
    type: 'INSTANCE',
    size: { x: 10, y: 20 },
    pluginData: [
      kalka('shader', '{"preset":"warp","colors":[],"speed":"fast","params":{}}'),
      kalka('style', '["only"]'),
      kalka('htmlTag', 'marquee'),
      kalka('exportSettings', '[{"scale":1,"format":"gif"}]')
    ],
    exportSettings: [
      { imageType: 'SVG' },
      { imageType: 'JPEG', constraint: { type: 'CONTENT_WIDTH', value: 300 } },
      { imageType: 'MP4' }
    ],
    symbolData: {
      symbolID: guid(10),
      uniformScaleFactor: 2,
      symbolOverrides: [{ guidPath: { guids: [guid(3)] }, fillGeometry: [{ commandsBlob: 0 }] }]
    },
    derivedSymbolData: [
      {
        guidPath: { guids: [guid(4)] },
        fillGeometry: [{ commandsBlob: 0, windingRule: 'NONZERO' }]
      }
    ],
    fillGeometry: [{ commandsBlob: 1 }, { commandsBlob: 7 }],
    vectorData: { vectorNetworkBlob: 1, normalizedSize: { x: 1, y: 1 } },
    derivedSymbolDataLayoutVersion: 3
  },
  {
    guid: guid(30),
    type: 'FRAME',
    name: 'Button',
    componentPropDefs: [
      { id: guid(40), name: 'Size', type: 'VARIANT', preferredValues: {} },
      { id: guid(41), name: 'Icon', type: 'INSTANCE_SWAP', initialValue: { guidValue: guid(50) } },
      {
        id: guid(42),
        name: 'Content',
        type: 'SLOT',
        description: 'Goes inside',
        preferredValues: { instanceSwapValues: [{ key: 'abc' }, { type: 'COMPONENT' }] },
        slotPropConfig: { displayByDefault: true, maxChildren: 3 }
      },
      { id: guid(43), name: '', type: 'TEXT' },
      { name: 'No id', type: 'BOOL' },
      {
        id: guid(44),
        name: 'Label',
        type: 'TEXT',
        initialValue: { textValue: { characters: 'Go' } }
      },
      { id: guid(45), name: 'Shown', type: 'BOOL', initialValue: { boolValue: false } },
      { id: guid(46), name: 'Tint', type: 'COLOR', description: '' }
    ],
    stateGroupPropertyValueOrders: [
      { property: 'Size', values: ['Small', 'Large'] },
      { property: 'Size', values: ['Ignored'] }
    ],
    publishID: { sessionID: 0xffffffff, localID: 0xffffffff },
    overrideKey: guid(60),
    symbolDescription: '',
    description: 'Only for styles',
    isSymbolPublishable: true,
    symbolLinks: [{ uri: 'https://example.com', displayName: 'Docs' }, { displayText: 'No uri' }]
  },
  {
    guid: guid(31),
    type: 'INSTANCE',
    name: '\uFEFFSize = Large ,\u00A0State=On, broken, __proto__=x',
    symbolData: { symbolID: guid(30) },
    componentPropDefs: [{ id: guid(40), name: 'Size', type: 'VARIANT' }],
    componentPropRefs: [
      { defID: guid(44), componentPropNodeField: 'TEXT_DATA' },
      { defID: guid(45), componentPropNodeField: 'VISIBLE', isDeleted: true },
      { defID: guid(41), componentPropNodeField: 'INHERIT_FILL_STYLE_ID' },
      { componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID' }
    ],
    componentPropAssignments: [
      { defID: guid(44), value: { textValue: { characters: 'Buy' } } },
      { defID: guid(45), varValue: { value: { boolValue: true } } },
      { defID: guid(41), varValue: { value: { symbolIdValue: { guid: guid(70) } } } },
      { defID: guid(46), varValue: { value: { textDataValue: { characters: 'Red' } } } },
      { defID: guid(47), value: { floatValue: 2 }, varValue: { value: { textValue: 'Bound' } } },
      { defID: guid(44), value: { boolValue: true } },
      { value: { boolValue: true } }
    ],
    propsAreBubbled: true,
    componentKey: 'key-1',
    sourceLibraryKey: 'lib-1',
    sharedSymbolVersion: 'v1',
    publishedVersion: 'p1'
  },
  {
    guid: guid(32),
    type: 'SYMBOL',
    name: 'Size=Small',
    componentPropDefs: [
      { id: guid(40), name: 'Size', type: 'VARIANT' },
      { id: guid(40), name: 'Renamed', type: 'VARIANT' }
    ],
    variantPropSpecs: [
      { propDefId: guid(40), value: 'Small' },
      { propDefId: guid(48) },
      { value: 'No id' }
    ],
    publishID: guid(80),
    description: 'Shown'
  },
  {
    guid: guid(33),
    type: 'SYMBOL',
    name: 'Size=Large',
    variantPropSpecs: [{ propDefId: guid(40), value: 'Large' }]
  },
  {
    guid: guid(12),
    type: 'RECTANGLE',
    fillPaints: [
      {
        type: 'GRADIENT_LINEAR',
        opacity: 0.5,
        stops: [
          { color: { r: 1, g: 0, b: 0, a: 1 }, position: 0 },
          { color: { r: 0, g: 0, b: 1, a: 0.5 }, position: 1 }
        ],
        transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
      },
      {
        type: 'IMAGE',
        image: { hash: new Uint8Array([0, 15, 255, 16]) },
        imageScaleMode: 'STRETCH',
        transform: { m00: 0.5, m01: 0, m02: 0.25, m10: 0, m11: 0.5, m12: 0 },
        paintFilter: { exposure: 0.3, contrast: -0.2, vibrance: Number.NaN, shadows: 0 },
        blendMode: 'MULTIPLY',
        visible: false
      },
      {
        type: 'IMAGE',
        image: { hash: new Uint8Array() },
        filterColorAdjust: {
          tint: 0.1,
          shadows: 0,
          highlights: 0,
          detail: 0,
          exposure: 0,
          vignette: 0,
          temperature: 0,
          vibrance: 0
        }
      },
      { type: 'IMAGE', paintFilter: { exposure: Number.POSITIVE_INFINITY } },
      {
        type: 'VIDEO',
        image: { hash: new Uint8Array([1, 2]) },
        video: { hash: new Uint8Array([3, 4]) },
        imageScaleMode: 'TILE',
        scale: 2
      },
      {
        type: 'PATTERN',
        sourceNodeId: guid(40),
        spacing: 0,
        patternSpacing: { x: 4, y: 8 },
        patternTileType: 'HORIZONTAL_HEXAGONAL',
        verticalAlignment: 'CENTER',
        horizontalAlignment: 'END'
      },
      {
        type: 'NOISE',
        noiseType: 'DUOTONE',
        density: Number.NaN,
        noiseSize: { x: 2, y: 2 },
        customEffectId: { guid: guid(41) }
      }
    ],
    strokePaints: [{ type: 'SOLID', color: { r: 0, g: 1, b: 0, a: 1 } }],
    strokeWeight: 3,
    strokeAlign: 'INSIDE',
    strokeCap: 'ROUND',
    strokeJoin: 'BEVEL',
    dashPattern: [4, 2],
    effects: [
      {
        type: 'DROP_SHADOW',
        color: { r: 0, g: 0, b: 0, a: 0.25 },
        offset: { x: 0, y: 4 },
        radius: 8
      },
      { type: 'REPEAT', count: 3 },
      {
        type: 'FOREGROUND_BLUR',
        radius: 4,
        blurOpType: 'PROGRESSIVE',
        startOffset: { x: 0.5, y: 0 },
        endOffset: { x: 0.5, y: 1 }
      },
      { type: 'BACKGROUND_BLUR', blurOpType: 'NORMAL', visible: false },
      {
        type: 'NOISE',
        noiseType: 'MULTITONE',
        noiseSize: { x: 3, y: 3 },
        density: 0.4,
        secondaryColor: { r: 1, g: 1, b: 1, a: 1 },
        opacity: 0.6
      },
      { type: 'GRAIN', clipToShape: false },
      { type: 'GLASS', refractionIntensity: 0.5, specularAngle: 45, bevelSize: 2 }
    ],
    styleIdForFill: { guid: guid(30) },
    styleIdForStrokeFill: { guid: { sessionID: 0xffffffff, localID: 0xffffffff } },
    styleIdForEffect: { assetRef: { key: 'abc', version: '1' } },
    videoPlayback: { autoplay: true, mediaLoop: true, startTimeMs: 1500, endTimeMs: 1000 }
  },
  {
    guid: guid(13),
    type: 'ELLIPSE',
    strokePaints: [{ type: 'SOLID' }],
    strokeAlign: 'OUTSIDE',
    styleType: 'EFFECT',
    videoPlayback: { muted: true, showControls: true, endTimeMs: 2500 }
  }
] as NodeChange[]

/** Prototype settings, scrolling, overlays and variable bindings. */
const PROTOTYPE_RECORDS: NodeChange[] = [
  {
    guid: guid(10),
    type: 'CANVAS',
    prototypeDevice: { type: 'PRESET', size: { x: 390, y: 844 }, rotation: 'CCW_90' },
    prototypeBackgroundColor: { r: 0.5, g: Number.NaN, b: 1, a: 1 },
    prototypeStartingPoint: { name: 'Flow' }
  },
  { guid: guid(11), type: 'CANVAS', prototypeDevice: { type: 'CUSTOM', size: { x: 0, y: 5 } } },
  {
    guid: guid(12),
    type: 'FRAME',
    scrollDirection: 'BOTH',
    scrollBehavior: 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME',
    overlayPositionType: 'MANUAL',
    overlayBackgroundInteraction: 'CLOSE_ON_CLICK_OUTSIDE',
    overlayBackgroundAppearance: {
      backgroundType: 'SOLID_COLOR',
      backgroundColor: { r: 0, g: 0, b: 0, a: 0.4 }
    },
    prototypeInteractions: [
      {
        event: { interactionType: 'AFTER_TIMEOUT', keyTrigger: { keyCodes: [13, 16] } },
        actions: [
          { connectionType: 'BACK' },
          { connectionType: 'URL', connectionURL: 'https://kalka.design', openUrlInNewTab: false },
          {
            connectionType: 'UPDATE_MEDIA_RUNTIME',
            mediaAction: 'SKIP_FORWARD',
            mediaSkipByAmount: Number.NaN,
            transitionNodeID: { sessionID: 4294967295, localID: 4294967295 }
          },
          {
            connectionType: 'INTERNAL_NODE',
            transitionNodeID: guid(3),
            navigationType: 'OVERLAY',
            transitionType: 'SLIDE_FROM_LEFT',
            transitionDuration: 0.30000001192092896,
            transitionShouldSmartAnimate: true,
            easingType: 'CUSTOM_SPRING',
            easingFunction: [1, 300, 20, 0],
            transitionPreserveScroll: true,
            overlayRelativePosition: { x: 4, y: Number.POSITIVE_INFINITY }
          },
          {
            connectionType: 'INTERNAL_NODE',
            transitionNodeID: guid(4),
            transitionType: 'MOVE_OUT_TO_TOP',
            easingType: 'CUSTOM_CUBIC',
            easingFunction: [0.1, 0.2, 0.3, 0.4]
          },
          {
            connectionType: 'INTERNAL_NODE',
            navigationType: 'SCROLL_TO',
            transitionType: 'INSTANT_TRANSITION'
          }
        ]
      },
      {
        isDeleted: true,
        event: { interactionType: 'ON_CLICK' },
        actions: [{ connectionType: 'BACK' }]
      },
      { event: { interactionType: 'ON_CLICK' }, actions: [{ connectionType: 'URL' }] },
      {
        event: { interactionType: 'ON_MEDIA_HIT', mediaHitTime: -2 },
        actions: [{ connectionType: 'CLOSE' }]
      },
      { event: { interactionType: 'ON_VOICE' }, actions: [{ connectionType: 'BACK' }] },
      { event: { interactionType: 'ON_CLICK' }, actions: [{ connectionType: 'NONE' }] },
      {
        event: { interactionType: 'ON_KEY_DOWN', transitionTimeout: 1.2345678 },
        actions: [
          {
            connectionType: 'SET_VARIABLE',
            targetVariable: { id: { guid: guid(40) } },
            targetVariableData: {
              dataType: 'EXPRESSION',
              resolvedDataType: 'FLOAT',
              value: {
                expressionValue: {
                  expressionFunction: 'ADDITION',
                  expressionArguments: [
                    { dataType: 'ALIAS', value: { alias: { guid: guid(40) } } },
                    { dataType: 'FLOAT', value: { floatValue: 0.1 } }
                  ]
                }
              }
            }
          },
          {
            connectionType: 'SET_VARIABLE',
            targetVariableID: guid(41),
            targetVariableData: {
              dataType: 'EXPRESSION',
              value: {
                expressionValue: {
                  expressionFunction: 'VAR_MODE_LOOKUP',
                  expressionArguments: [
                    { dataType: 'ALIAS', value: { alias: { guid: guid(42) } } },
                    { dataType: 'STRING', value: { textValue: '1:7' } }
                  ]
                }
              }
            }
          },
          {
            connectionType: 'SET_VARIABLE',
            targetVariable: { id: { assetRef: { key: 'library' } } },
            targetVariableData: { dataType: 'MAP' }
          },
          {
            connectionType: 'SET_VARIABLE_MODE',
            targetVariableSetID: { guid: guid(50) },
            targetVariableModeID: guid(51)
          },
          {
            connectionType: 'CONDITIONAL',
            conditionalActions: [
              {
                condition: {
                  dataType: 'EXPRESSION',
                  value: {
                    expressionValue: {
                      expressionFunction: 'EQUALS',
                      expressionArguments: [
                        { dataType: 'BOOLEAN', value: { boolValue: true } },
                        {
                          dataType: 'COLOR',
                          value: { colorValue: { r: 1, g: 0.5, b: 0, a: Number.NaN } }
                        }
                      ]
                    }
                  }
                },
                actions: [{ connectionType: 'CLOSE' }, { connectionType: 'NONE' }]
              },
              { actions: [{ connectionType: 'BACK' }] }
            ]
          },
          {
            connectionType: 'CONDITIONAL',
            conditionalActions: [{ condition: { dataType: 'FONT_STYLE' }, actions: [] }]
          }
        ]
      }
    ]
  },
  {
    guid: guid(13),
    type: 'RECTANGLE',
    pluginData: [
      kalka('boundVariables', '{"opacity":"1:90","width":"1:91","x":3,"x":"1:92","y":"1:93","y":4}')
    ],
    variableConsumptionMap: {
      entries: [
        {
          variableField: 'OPACITY',
          variableData: { dataType: 'ALIAS', value: { alias: { guid: guid(60) } } }
        },
        { variableField: 'WIDTH', variableData: { dataType: 'FLOAT', value: { floatValue: 3 } } },
        { variableField: 'CORNER_RADIUS', variableData: { dataType: 'ALIAS', value: {} } },
        { variableData: { dataType: 'ALIAS', value: { alias: { guid: guid(61) } } } }
      ]
    },
    parameterConsumptionMap: {
      entries: [
        {
          variableField: 'STACK_SPACING',
          variableData: {
            dataType: 'EXPRESSION',
            value: {
              expressionValue: {
                expressionFunction: 'MULTIPLY',
                expressionArguments: [
                  { dataType: 'FLOAT', value: { floatValue: 2 } },
                  { dataType: 'ALIAS', value: { alias: { guid: guid(62) } } }
                ]
              }
            }
          }
        },
        {
          variableField: 'VISIBLE',
          variableData: {
            dataType: 'EXPRESSION',
            value: {
              expressionValue: {
                expressionFunction: 'IS_TRUTHY',
                expressionArguments: [{ dataType: 'ALIAS', value: { alias: { guid: guid(63) } } }]
              }
            }
          }
        },
        {
          variableField: 'OPACITY',
          variableData: { dataType: 'ALIAS', value: { alias: { guid: guid(64) } } }
        }
      ]
    },
    variableModeBySetMap: {
      entries: [
        { variableSetID: { guid: guid(70) }, variableModeID: guid(71) },
        { variableSetID: { guid: guid(70) }, variableModeID: guid(72) },
        { variableSetID: { assetRef: { key: 'library' } }, variableModeID: guid(73) }
      ]
    },
    fillPaints: [
      { type: 'SOLID', colorVar: { dataType: 'ALIAS', value: { alias: { guid: guid(80) } } } },
      { type: 'SOLID' }
    ],
    strokePaints: [
      { type: 'SOLID', colorVar: { dataType: 'ALIAS', value: { alias: { guid: guid(81) } } } }
    ],
    effects: [
      {
        type: 'DROP_SHADOW',
        radiusVar: { dataType: 'ALIAS', value: { alias: { guid: guid(82) } } },
        yVar: { dataType: 'ALIAS', value: { alias: { guid: guid(83) } } }
      }
    ]
  },
  {
    guid: guid(14),
    type: 'RECTANGLE',
    pluginData: [kalka('boundVariables', '["1:1"]')]
  }
] as NodeChange[]

/** Bindings the JavaScript conversion refuses, which the engine must refuse the same way. */
const REFUSED: NodeChange[] = [
  {
    guid: guid(1),
    type: 'RECTANGLE',
    variableConsumptionMap: {
      entries: [
        {
          variableField: 'WIDTH',
          variableData: {
            dataType: 'EXPRESSION',
            value: {
              expressionValue: {
                expressionFunction: 'MULTIPLY',
                expressionArguments: [
                  { dataType: 'FLOAT', value: { floatValue: 2 } },
                  { dataType: 'FLOAT', value: { floatValue: 3 } }
                ]
              }
            }
          }
        }
      ]
    }
  }
] as NodeChange[]

const triangle = encodeVectorNetworkBlob(
  {
    vertices: [
      { x: 0, y: 0, handleMirroring: 'ANGLE_AND_LENGTH', strokeJoin: 'ROUND', cornerRadius: 4 },
      { x: 10, y: 0.1, strokeCap: 'ARROW_LINES' },
      { x: 5, y: 20 }
    ],
    segments: [
      { start: 0, end: 1, tangentStart: { x: 1, y: 0.3 }, tangentEnd: { x: 0, y: -2 } },
      { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
      { start: 2, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
    ],
    regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }]
  },
  new Map([
    ['ANGLE_AND_LENGTH|ROUND|4', 1],
    ['NONE|ARROW_LINES||', 3]
  ]),
  [2]
)
const twoRegions = encodeVectorNetworkBlob({
  vertices: [{ x: 0, y: 0 }],
  segments: [{ start: 0, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
  regions: [
    { windingRule: 'EVENODD', loops: [[0], []] },
    { windingRule: 'NONZERO', loops: [] }
  ]
})
const outline = encodePathCommandsBlob([
  { type: 'M', x: 0, y: 0 },
  { type: 'L', x: 10, y: 0 },
  { type: 'Z' }
])
const VECTOR_BLOBS = [triangle, outline, new Uint8Array(), triangle.subarray(0, 30), twoRegions]
const brush = {
  type: 'SCATTER',
  id: 'brush-1',
  gap: 2,
  wiggle: 0.5,
  sizeJitter: 0,
  angularJitter: 1e-7,
  rotation: -3,
  reverse: true,
  seed: 42,
  extra: 'dropped'
}

/** Vector networks, outlines and stroke shapes, read from the message's blobs. */
const VECTOR_RECORDS: NodeChange[] = [
  {
    guid: guid(30),
    type: 'VECTOR',
    size: { x: 20, y: 20 },
    vectorData: {
      vectorNetworkBlob: 0,
      normalizedSize: { x: 10, y: 20 },
      styleOverrideTable: [
        { styleID: 1, handleMirroring: 'ANGLE_AND_LENGTH', strokeJoin: 'ROUND', cornerRadius: 4 },
        { styleID: 2, fillPaints: [{ type: 'SOLID', visible: true }] },
        { styleID: 3, strokeCap: 'ARROW_LINES' },
        { styleID: 3, strokeCap: 'ROUND', strokeJoin: 'BEVEL' }
      ]
    },
    fillGeometry: [{ windingRule: 'ODD', commandsBlob: 1, styleID: 2 }],
    strokeGeometry: [
      { windingRule: 'NONZERO', commandsBlob: 1 },
      { commandsBlob: 2 },
      { commandsBlob: 99 }
    ],
    dashPattern: [4, 2],
    miterLimit: 10,
    borderTopWeight: 2,
    borderLeftWeight: Number.NaN,
    borderStrokeWeightsIndependent: true,
    variableWidthPoints: [
      { position: 0.5, ascent: 1 },
      { position: Number.NaN },
      { descent: 0.25 }
    ],
    pluginData: [kalka('strokeBrush', JSON.stringify(brush))]
  },
  {
    guid: guid(31),
    type: 'ELLIPSE',
    arcData: { startingAngle: 1, innerRadius: Number.NaN },
    strokeJoin: 'BEVEL',
    strokeCap: 'SQUARE',
    vectorData: { vectorNetworkBlob: 3, normalizedSize: { x: 1, y: 1 } },
    pluginData: [kalka('strokeBrush', JSON.stringify({ ...brush, gap: '2' }))]
  },
  {
    guid: guid(32),
    type: 'VECTOR',
    vectorData: { vectorNetworkBlob: 4, normalizedSize: { x: 0, y: 5 } },
    fillGeometry: [
      { windingRule: 'NONZERO', commandsBlob: 1 },
      { windingRule: 'ODD', commandsBlob: 1 }
    ],
    pluginData: [kalka('strokeBrush', '{not json')]
  },
  {
    guid: guid(33),
    type: 'VECTOR',
    size: { x: 8, y: 0 },
    vectorData: { vectorNetworkBlob: 0, normalizedSize: { x: 4, y: 4 } },
    fillGeometry: [{ windingRule: 'ODD', commandsBlob: 1 }]
  },
  { guid: guid(34), type: 'VECTOR', vectorData: { vectorNetworkBlob: 7 } }
] as NodeChange[]

/** A path's commands as Figma saves them: a command byte, then its points as float pairs. */
function pathBlob(commands: Array<[number, ...number[]]>): Uint8Array {
  const size = commands.reduce((total, [, ...points]) => total + 1 + points.length * 4, 0)
  const view = new DataView(new ArrayBuffer(size))
  let offset = 0
  for (const [command, ...points] of commands) {
    view.setUint8(offset++, command)
    for (const value of points) {
      view.setFloat32(offset, value, true)
      offset += 4
    }
  }
  return new Uint8Array(view.buffer)
}

const TEXT_BLOBS = [
  // A line reaching past a 100 × 50 box on every side but the top right.
  pathBlob([[1, -10, -5], [2, 200, 120], [0]]),
  // A vector network with no vertex, segment or region.
  new Uint8Array(12),
  // A whitespace glyph: a lone close.
  new Uint8Array([0]),
  // A network cut short.
  new Uint8Array(4)
]

const textPath = (localID: number, vectorNetworkBlob: number, extra: Partial<NodeChange> = {}) =>
  ({
    guid: guid(localID),
    type: 'TEXT_PATH',
    size: { x: 100, y: 50 },
    transform: { m00: 1, m01: 0, m02: 10, m10: 0, m11: 1, m12: 20 },
    vectorData: { vectorNetworkBlob, normalizedSize: { x: 100, y: 50 } },
    ...extra
  }) as NodeChange

/** Text records that reach each branch of the text, font and glyph conversion. */
const TEXT_RECORDS: NodeChange[] = [
  {
    guid: guid(30),
    type: 'TEXT',
    fontName: { family: 'Roboto', style: 'SemiBold Italic', postscript: '' },
    fontSize: 20,
    lineHeight: { value: 150, units: 'PERCENT' },
    letterSpacing: { value: -2, units: 'PERCENT' },
    textDecoration: 'UNDERLINE',
    textDecorationThickness: { value: Number.NaN, units: 'PIXELS' },
    textUnderlineOffset: { value: 2, units: 'PIXELS' },
    fontVariantCaps: 'ALL_SMALL',
    fontVariantCommonLigatures: false,
    toggledOnOTFeatures: ['PCAP', 'CASE'],
    toggledOffOTFeatures: ['ZERO'],
    fontVariations: [
      { axisTag: 0x77676874, value: 650 },
      { axisName: 'opsz', value: 14 },
      { axisName: 'none' }
    ],
    textData: {
      characters: 'Hi\nthere',
      lines: [{ lineType: 'ORDERED_LIST', indentationLevel: 2 }, { lineType: 'PLAIN' }]
    },
    derivedTextData: {
      layoutSize: { x: 60, y: 24 },
      baselines: [{ lineHeight: 23.5, lineY: 0, position: { x: 0, y: 18 } }],
      glyphs: [{ commandsBlob: 2, position: { x: 1, y: 18 }, fontSize: 20, advance: 0.5 }]
    },
    textTruncation: 'ENDING',
    maxLines: 2,
    paragraphSpacing: 4,
    pluginData: [kalka('textDirection', 'RTL')]
  },
  {
    // A file from before derivedTextData, its layout beside the characters; a glyph whose
    // outline is missing drops them all.
    guid: guid(31),
    type: 'TEXT',
    fontName: { family: 'Inter', style: 'Light 300', postscript: '' },
    lineHeight: { value: 16, units: 'PIXELS' },
    textData: {
      characters: 'Old',
      layoutSize: { x: 30, y: 14 },
      baselines: [
        { lineHeight: 14.2, lineY: 0, position: { x: 0, y: 11 } },
        { lineHeight: 14.2, lineY: 16, position: { x: 0, y: 27 } }
      ],
      glyphs: [{ commandsBlob: 9, position: { x: 0, y: 11 }, fontSize: 12 }]
    }
  },
  {
    // Kalka's own unshaped text: one line, an offset map one entry longer than the text.
    guid: guid(32),
    type: 'TEXT',
    textData: { characters: 'ab', lines: [{ lineType: 'PLAIN' }] },
    derivedTextData: {
      baselines: [{ lineHeight: 17, lineY: 0, position: { x: 0, y: 12 } }],
      glyphs: [{ commandsBlob: 2, position: { x: 0, y: 12 }, fontSize: 14 }],
      logicalIndexToCharacterOffsetMap: [0, 7, 14]
    }
  },
  {
    guid: guid(33),
    type: 'TEXT',
    fontSize: Number.NaN,
    lineHeight: { value: 1.4, units: 'RAW' },
    letterSpacing: { value: 3, units: 'PIXELS' },
    textData: { lines: [{ lineType: 'UNORDERED_LIST' }] }
  },
  textPath(34, 1, {
    fillGeometry: [{ commandsBlob: 0 }],
    derivedTextData: {
      glyphs: [
        {
          commandsBlob: 2,
          position: { x: 5, y: 40 },
          fontSize: 12,
          firstCharacter: 0,
          advance: 0.6,
          rotation: -0.5
        }
      ]
    },
    pluginData: [kalka('textPathBox', '{"x": 2, "y": 3, "width": 90, "height": 40}')]
  }),
  textPath(35, 3, { fillGeometry: [{ commandsBlob: 0 }] }),
  textPath(36, 1, { pluginData: [kalka('textPathBox', '{"x": 1, "width": 9, "height": 9}')] })
] as NodeChange[]

/** The blobs the records above name; index 7 is missing on purpose. */
const BLOBS = [new Uint8Array([1, 2, 3, 4, 5]), new Uint8Array([9])]

describe('the engine converts records as the JavaScript conversion does', () => {
  test('edge cases', async () => {
    const file = new Uint8Array(await figArchiveOf(RECORDS, BLOBS))
    expect(bothMismatches(file)).toEqual([])
  })

  test('vector networks, outlines and strokes', async () => {
    const file = new Uint8Array(await figArchiveOf(VECTOR_RECORDS, VECTOR_BLOBS))
    expect(bothMismatches(file)).toEqual([])
  })

  test('text edge cases', async () => {
    const file = new Uint8Array(await figArchiveOf(TEXT_RECORDS, TEXT_BLOBS))
    expect(bothMismatches(file)).toEqual([])
  })

  test('prototype and variable bindings', async () => {
    const file = new Uint8Array(await figArchiveOf(PROTOTYPE_RECORDS))
    expect(bothMismatches(file)).toEqual([])
  })

  test('a binding neither can read', async () => {
    const file = new Uint8Array(await figArchiveOf(REFUSED))
    const message = 'Variable expression must contain one alias'
    expect(() => nodeChangeToProps(REFUSED[0], [])).toThrow(message)
    expect(() => engineMismatches(file)).toThrow(message)
    expect(() => engineMismatches(file, 20, 'store')).toThrow(message)
  })

  for (const name of [
    'circle-text.fig',
    'gold-preview.fig',
    'slots.fig',
    'variable-override-precedence.fig'
  ]) {
    // Four conversions of a whole file take about 5 s, bun's own limit, for the largest.
    test(
      name,
      () => {
        expect(bothMismatches(readFixtureBytes(name))).toEqual([])
      },
      30_000
    )
  }
})
