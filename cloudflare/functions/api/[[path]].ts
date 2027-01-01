import app from '../../src/app.ts'
import type { Env } from '../../src/context.ts'

export const onRequest: PagesFunction<Env> = (c) => app.fetch(c.request, c.env)
