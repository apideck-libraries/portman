import type { OpenCollection } from '@opencollection/types'

// The package's root entry only exports OpenCollection. Its subpaths resolve differently under
// classic and modern module resolution, so derive the nested types from the root type instead.
type Item = NonNullable<OpenCollection['items']>[number]
type WithKey<T, K extends PropertyKey> = T extends unknown ? (K extends keyof T ? T : never) : never

export type HttpRequest = WithKey<Item, 'http'>
export type HttpDetails = NonNullable<HttpRequest['http']>
export type HttpRequestExample = NonNullable<HttpRequest['examples']>[number]
export type Auth = NonNullable<NonNullable<OpenCollection['request']>['auth']>
