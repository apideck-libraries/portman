/* eslint-disable @typescript-eslint/explicit-module-boundary-types, @typescript-eslint/no-explicit-any */
export const orderCollectionRequests = (obj: any, orderOfOperations: any = []): any => {
  // Normalize orderOfOperations ({id}) to match with Postman format (:id)
  const regStart = new RegExp('{', 'g')
  const regEnd = new RegExp('}', 'g')
  const regEx = new RegExp('/', 'g')
  const orderOfOperationsNorm = orderOfOperations.map(item => {
    item = item.replace(regStart, ':').replace(regEnd, '').replace(regEx, '/')

    // Let a wildcard match any characters, one at the end already matches any suffix
    item = item.replace(/\*(?!$)/g, '.*')

    // Add string terminator for exact match if not wildcarded
    return item.endsWith('*') ? item : `${item}$`
  })

  // Sort requests in folders
  obj.item.map(pmFolder => {
    if (pmFolder.item && pmFolder.item.length > 0) {
      if (pmFolder.item[0]?.item) return //skip nested folders for now
      // Go into Postman folder
      pmFolder.item.map(request => {
        if (!request?.request?.url?.path) return //skip nested folders for now (no path
        //Normalize Postman request url paths for sorting
        const postmanPath = request?.request?.url?.path.join('/')
        // let postmanPath = request.request.url.path.join('/').replace(/:([^\s]+)/g,'{$1}')
        const postmanMethod = request.request.method
        request._portman_operation = postmanMethod + '::/' + postmanPath
      })
    }
    if (pmFolder.item) {
      // Sort requests in folder
      pmFolder.item = pmFolder.item.sort(propComparatorPortmanOperation(orderOfOperationsNorm))
    }
  })

  // Prepare requests on root level
  obj.item.map(request => {
    if (!request.item) {
      //Normalize Postman request url paths for sorting
      const postmanPath = request.request.url.path.join('/')
      const postmanMethod = request.request.method
      request._portman_operation = postmanMethod + '::/' + postmanPath
    }
  })

  // Sort root items
  if (obj.item && obj.item.length > 0) {
    obj.item = obj.item.sort(propComparatorPortmanOperation(orderOfOperationsNorm))
  }
  return obj
}

/**
 * Compare function - Sort with priority logic for items in array, keep order for non-priority items
 * @param priorityArr Array with priority items
 * @returns {(function(*=, *=): (number|number))|*}
 */
const propComparatorPortmanOperation = (priorityArr: any): any => {
  return (a, b) => {
    if (
      a['_portman_operation'] === undefined ||
      b['_portman_operation'] === undefined ||
      a['_portman_operation'] === b['_portman_operation']
    ) {
      return 0
    }
    if (!Array.isArray(priorityArr)) {
      return 0
    }
    const ia = priorityArr.findIndex(pri => a['_portman_operation'].match(pri))
    const ib = priorityArr.findIndex(pri => b['_portman_operation'].match(pri))
    if (ia !== -1) {
      return ib !== -1 ? ia - ib : -1
    }
    return ib !== -1 || a > b ? 1 : a < b ? -1 : 0
  }
}
