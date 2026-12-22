import { parseSchema, validateSchema } from '../schema-runtime'
import source from './schema/fig.kiwi?raw'

/** The schema Kalka writes its own files and pastes in, checked once as it loads. */
const figmaSchema = parseSchema(source)
validateSchema(figmaSchema)

export default figmaSchema
