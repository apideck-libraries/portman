import { orderCollectionRequests } from '../../application'

describe('orderCollectionRequests()', () => {
  it('should order the postman request items in folder in the order like defined', () => {
    const order = [
      'POST::/crm/{id}',
      'POST::/crm/monkies/{id}',
      'GET::/crm/{crmId}/monkies/{id}',
      'GET::/crm/monkies/{id}'
    ]
    const obj = {
      item: [
        {
          name: 'Monkeys',
          item: [
            {
              request: {
                url: {
                  path: ['crm', 'monkies', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'GET'
              }
            },
            {
              request: {
                url: {
                  path: ['crm', ':crmId', 'monkies', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'crmId',
                      description: '(Required) ID of the crm you are acting upon.'
                    },
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'GET'
              }
            },
            {
              request: {
                url: {
                  path: ['crm', 'monkies', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'POST'
              }
            },
            {
              request: {
                url: {
                  path: ['crm', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'GET'
              }
            },
            {
              request: {
                url: {
                  path: ['crm', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'POST'
              }
            }
          ]
        }
      ]
    }

    const transform = orderCollectionRequests(obj, order)
    expect(transform).toMatchSnapshot()
  })
  it('should order the postman request items in root in the order like defined', () => {
    const order = [
      'POST::/crm/{id}',
      'POST::/crm/monkies/{id}',
      'GET::/crm/{crmId}/monkies/{id}',
      'POST::/crm/{id}/status',
      'GET::/crm/monkies/{id}'
    ]
    const obj = {
      item: [
        {
          request: {
            url: {
              path: ['crm', 'monkies', ':id'],
              variable: [
                {
                  disabled: false,
                  type: 'any',
                  value: '<string>',
                  key: 'id',
                  description: '(Required) ID of the monkey you are acting upon.'
                }
              ]
            },
            method: 'GET'
          }
        },
        {
          request: {
            url: {
              path: ['crm', ':id', 'status'],
              variable: [
                {
                  disabled: false,
                  type: 'any',
                  value: '<string>',
                  key: 'id',
                  description: '(Required) ID of the monkey you are acting upon.'
                }
              ]
            },
            method: 'POST'
          }
        },
        {
          request: {
            url: {
              path: ['crm', ':crmId', 'monkies', ':id'],
              variable: [
                {
                  disabled: false,
                  type: 'any',
                  value: '<string>',
                  key: 'crmId',
                  description: '(Required) ID of the crm you are acting upon.'
                },
                {
                  disabled: false,
                  type: 'any',
                  value: '<string>',
                  key: 'id',
                  description: '(Required) ID of the monkey you are acting upon.'
                }
              ]
            },
            method: 'GET'
          }
        },
        {
          request: {
            url: {
              path: ['crm', 'monkies', ':id'],
              variable: [
                {
                  disabled: false,
                  type: 'any',
                  value: '<string>',
                  key: 'id',
                  description: '(Required) ID of the monkey you are acting upon.'
                }
              ]
            },
            method: 'POST'
          }
        },
        {
          request: {
            url: {
              path: ['crm', ':id'],
              variable: [
                {
                  disabled: false,
                  type: 'any',
                  value: '<string>',
                  key: 'id',
                  description: '(Required) ID of the monkey you are acting upon.'
                }
              ]
            },
            method: 'GET'
          }
        },
        {
          request: {
            url: {
              path: ['crm', ':id'],
              variable: [
                {
                  disabled: false,
                  type: 'any',
                  value: '<string>',
                  key: 'id',
                  description: '(Required) ID of the monkey you are acting upon.'
                }
              ]
            },
            method: 'POST'
          }
        }
      ]
    }

    const transform = orderCollectionRequests(obj, order)
    expect(transform).toMatchSnapshot()
  })

  it('should not order the postman request items ', () => {
    const order = []
    const obj = {
      item: [
        {
          name: 'Monkeys',
          item: [
            {
              request: {
                url: {
                  path: ['crm', 'monkies', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'GET'
              }
            },
            {
              request: {
                url: {
                  path: ['crm', 'monkies', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'POST'
              }
            },
            {
              request: {
                url: {
                  path: ['crm', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'GET'
              }
            },
            {
              request: {
                url: {
                  path: ['crm', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'POST'
              }
            }
          ]
        }
      ]
    }

    const transform = orderCollectionRequests(obj, order)
    expect(transform).toMatchSnapshot()
  })
  it('should order the postman request items in the wildcard order', () => {
    const order = ['POST::/*', 'GET::/*', 'PUT::/*']
    const obj = {
      item: [
        {
          name: 'Monkeys',
          item: [
            {
              request: {
                url: {
                  path: ['crm', 'monkies', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'GET'
              }
            },
            {
              request: {
                url: {
                  path: ['crm', ':crmId', 'monkies', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'crmId',
                      description: '(Required) ID of the crm you are acting upon.'
                    },
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'GET'
              }
            },
            {
              request: {
                url: {
                  path: ['crm', 'monkies', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'POST'
              }
            },
            {
              request: {
                url: {
                  path: ['crm', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'GET'
              }
            },
            {
              request: {
                url: {
                  path: ['crm', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'POST'
              }
            },
            {
              request: {
                url: {
                  path: ['crm', ':id'],
                  variable: [
                    {
                      disabled: false,
                      type: 'any',
                      value: '<string>',
                      key: 'id',
                      description: '(Required) ID of the monkey you are acting upon.'
                    }
                  ]
                },
                method: 'PUT'
              }
            }
          ]
        }
      ]
    }

    const transform = orderCollectionRequests(obj, order)
    expect(transform).toMatchSnapshot()
  })

  it.each([
    ['GET::*/columns', 'GET::/crm/leads/columns'],
    ['GET::/crm/*/columns', 'GET::/crm/leads/columns'],
    ['*::/crm/leads', 'POST::/crm/leads']
  ])('should order the postman request items with the wildcard in %s', (pattern, expected) => {
    const operations = [
      'GET::/crm',
      'POST::/crm/leads',
      'GET::/crm/columns/{id}',
      'GET::/crm/leads/columns'
    ]
    const obj = {
      item: [
        {
          name: 'crm',
          item: operations.map(operation => {
            const [method, path] = operation.split('::')
            return { request: { method, url: { path: path.slice(1).split('/') } } }
          })
        }
      ]
    }

    const transform = orderCollectionRequests(obj, [pattern, 'POST::*', 'GET::*'])
    expect(transform.item[0].item[0]._portman_operation).toBe(expected)
  })
})
