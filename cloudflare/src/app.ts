import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { authRoutes, loadSession } from './auth.ts'
import { bad, need, type AppEnv } from './context.ts'
import { insightRoutes } from './insights.ts'
import { peopleRoutes } from './people.ts'
import { photoRoutes } from './photos.ts'
import { publicSiteRoutes, siteRoutes } from './site.ts'

const app = new Hono<AppEnv>()

app.onError((e, c) => {
  if (e instanceof HTTPException) return c.json({ detail: e.message }, e.status)
  console.error(e)
  return c.json({ detail: 'Something went wrong on the server.' }, 500)
})
app.notFound((c) => c.json({ detail: 'Not found.' }, 404))

app.use('/api/*', async (c, next) => {
  // Cross-site request forgery guard: browsers do not let other sites add this header.
  if (!['GET', 'HEAD'].includes(c.req.method) && c.req.header('X-Requested-With') !== 'fetch') throw bad('The request is not valid.')
  await next()
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
})
app.use('/api/*', loadSession)

authRoutes(app)
publicSiteRoutes(app)

// Everything registered below needs a signed-in, approved user.
app.use('/api/*', need())
peopleRoutes(app)
photoRoutes(app)
insightRoutes(app)
siteRoutes(app)

export default app
