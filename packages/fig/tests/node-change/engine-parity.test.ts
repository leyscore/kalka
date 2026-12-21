import { describe, expect, test } from 'bun:test'

import { nodeChangeToProps } from '#fig/node-change/index'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { engineMismatches } from '../helpers/engine-parity'
import { figArchiveOf, readFixtureBytes } from '../helpers/fig-fixtures'

const guid = (localID: number) => ({ sessionID: 1, localID })
const kalka = (key: string, value: string) => ({ pluginID: 'kalka', key, value })

/** Records that reach the branches the fixtures may not: one of each kind of edge case. */
const RECORDS: NodeChange[] = [
  { guid: guid(1), type: 'DOCUMENT', name: 'Document' },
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

describe('the engine converts records as the JavaScript conversion does', () => {
  test('edge cases', async () => {
    const file = new Uint8Array(await figArchiveOf(RECORDS))
    expect(engineMismatches(file)).toEqual([])
  })

  test('a binding neither can read', async () => {
    const file = new Uint8Array(await figArchiveOf(REFUSED))
    const message = 'Variable expression must contain one alias'
    expect(() => nodeChangeToProps(REFUSED[0], [])).toThrow(message)
    expect(() => engineMismatches(file)).toThrow(message)
  })

  for (const name of [
    'circle-text.fig',
    'gold-preview.fig',
    'slots.fig',
    'variable-override-precedence.fig'
  ]) {
    test(name, () => {
      expect(engineMismatches(readFixtureBytes(name))).toEqual([])
    })
  }
})
