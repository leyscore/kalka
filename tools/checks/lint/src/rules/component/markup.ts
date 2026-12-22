import {
  binds,
  callsIn,
  componentOf,
  elementsIn,
  expressionsIn,
  isLiteralText,
  isNativeElement,
  sets,
  templateRule,
  writtenValue
} from '#lint/component.ts'
import { both, files, isComponent, isShippedComponent, not, under } from '#lint/paths.ts'
import { rule, type RuleSet } from '#lint/rule.ts'
import { countLines } from '#lint/rules/composables.ts'

const SECTION_LINES = 250

/** `useButtonUI` and the like, which build class names and belong in the script. */
const isUIHelper = (name: string): boolean => /^use(?=[^a-z]).*UI$/.test(name)

export const markupRules: RuleSet = {
  'no-vue-style-blocks': rule({
    about: 'Components are styled with utilities and tokens.',
    message: 'Style this with Tailwind utilities or the tokens of app.css, not a <style> block.',
    files: isShippedComponent,
    visit: (file) => ({
      Program(program) {
        if (componentOf(file).styles.length > 0) file.flag(program)
      }
    })
  }),

  'no-native-title-attributes-in-vue': templateRule({
    about: 'Hints use the shared tooltip.',
    message: 'Show this hint with the shared tooltip instead of a native title.',
    files: isShippedComponent,
    complaint: (template) =>
      elementsIn(template).some(
        (element) => isNativeElement(element) && element.props.some((prop) => sets(prop, 'title'))
      )
  }),

  'no-hardcoded-tip-labels-in-vue': templateRule({
    about: 'Tooltip labels are translated.',
    message: 'Bind the Tip label to a translated message.',
    files: isShippedComponent,
    complaint: (template) =>
      elementsIn(template).some(
        ({ props, tag }) =>
          tag === 'Tip' &&
          props.some(
            (prop) =>
              writtenValue(prop, 'label') !== undefined ||
              (binds(prop, 'label') && isLiteralText(prop.exp))
          )
      )
  }),

  'no-raw-svg-in-app-vue-templates': templateRule({
    about: 'Icons come from the icon set.',
    message: 'Use an icon component instead of an inline <svg>.',
    files: isShippedComponent,
    complaint: (template) => elementsIn(template).some(({ tag }) => tag === 'svg')
  }),

  'no-ui-helper-calls-in-vue-templates': templateRule({
    about: 'Style helpers run in the script, once.',
    message: 'Call this use*UI() helper in the script, or inside a shared component.',
    files: both(isComponent, under('src/components')),
    complaint: (template) =>
      expressionsIn(template).some((expression) => callsIn(expression).some(isUIHelper))
  }),

  'no-large-property-section-components': rule({
    about: 'Sections of the properties panel stay small.',
    message: `Split this section: it has more than ${SECTION_LINES} lines.`,
    files: both(
      both(isComponent, under('src/components/properties')),
      not(files('src/components/properties/layout/size/SizeControls.vue'))
    ),
    visit: ({ code, flag }) => ({
      Program(program) {
        if (countLines(code.text) > SECTION_LINES) flag(program)
      }
    })
  })
}
