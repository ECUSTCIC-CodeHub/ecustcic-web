import { defineRouteMiddleware } from '@astrojs/starlight/route-data'

export const onRequest = defineRouteMiddleware(({ locals }, next) => {
  locals.starlightRoute.siteTitleHref = '/'
  return next()
})
