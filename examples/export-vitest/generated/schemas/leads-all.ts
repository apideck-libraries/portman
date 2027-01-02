export const schema = {
  "x-graphql-type-name": "LeadList",
  "type": "object",
  "required": [
    "status_code",
    "status",
    "service",
    "resource",
    "operation",
    "data"
  ],
  "properties": {
    "status_code": {
      "type": "integer",
      "description": "HTTP Response Status Code",
      "example": 200
    },
    "status": {
      "type": "string",
      "description": "HTTP Response Status",
      "example": "OK"
    },
    "service": {
      "type": "string",
      "description": "Apideck ID of service provider",
      "example": "zoho-crm"
    },
    "resource": {
      "type": "string",
      "description": "Unified API resource name",
      "example": "companies"
    },
    "operation": {
      "type": "string",
      "description": "Operation performed",
      "example": "one"
    },
    "data": {
      "type": "array",
      "items": {
        "required": [
          "name",
          "company_name"
        ],
        "x-pii": [
          "name",
          "email",
          "first_name",
          "last_name"
        ],
        "properties": {
          "id": {
            "type": "string",
            "example": "12345",
            "readOnly": true
          },
          "owner_id": {
            "type": "string",
            "example": "54321"
          },
          "company_id": {
            "type": "string",
            "example": "2",
            "nullable": true
          },
          "company_name": {
            "type": "string",
            "example": "Spacex",
            "nullable": true
          },
          "contact_id": {
            "type": "string",
            "example": "2",
            "nullable": true
          },
          "name": {
            "type": "string",
            "example": "Elon Musk"
          },
          "first_name": {
            "type": "string",
            "example": "Elon",
            "nullable": true
          },
          "last_name": {
            "type": "string",
            "example": "Musk",
            "nullable": true
          },
          "description": {
            "type": "string",
            "example": "A thinker",
            "nullable": true
          },
          "prefix": {
            "type": "string",
            "example": "Sir",
            "nullable": true
          },
          "title": {
            "type": "string",
            "example": "CEO",
            "nullable": true
          },
          "status": {
            "type": "string",
            "example": "New",
            "nullable": true
          },
          "monetary_amount": {
            "type": "number",
            "example": 75000,
            "nullable": true
          },
          "currency": {
            "type": "string",
            "example": "USD",
            "nullable": true
          },
          "fax": {
            "type": "string",
            "example": "+12129876543",
            "nullable": true
          },
          "websites": {
            "type": "array",
            "items": {
              "type": "object",
              "required": [
                "url"
              ],
              "properties": {
                "id": {
                  "type": "string",
                  "example": "12345",
                  "nullable": true
                },
                "url": {
                  "type": "string",
                  "example": "http://example.com"
                },
                "type": {
                  "type": "string",
                  "x-graphql-type-name": "WebsiteType",
                  "enum": [
                    "primary",
                    "secondary",
                    "work",
                    "personal",
                    "other"
                  ],
                  "example": "primary"
                }
              }
            }
          },
          "addresses": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "example": "123",
                  "nullable": true
                },
                "type": {
                  "type": "string",
                  "x-graphql-type-name": "AddressType",
                  "enum": [
                    "primary",
                    "secondary",
                    "home",
                    "office",
                    "shipping",
                    "billing",
                    "other"
                  ],
                  "example": "primary"
                },
                "name": {
                  "type": "string",
                  "example": "HQ US",
                  "nullable": true
                },
                "line1": {
                  "type": "string",
                  "example": "Main street",
                  "description": "Line 1 of the address e.g. number, street, suite, apt #, etc.",
                  "nullable": true
                },
                "line2": {
                  "type": "string",
                  "example": "apt #",
                  "description": "Line 2 of the address",
                  "nullable": true
                },
                "city": {
                  "type": "string",
                  "example": "San Francisco",
                  "description": "Name of city.",
                  "nullable": true
                },
                "state": {
                  "type": "string",
                  "example": "CA",
                  "description": "Name of state",
                  "nullable": true
                },
                "postal_code": {
                  "type": "string",
                  "example": "94104",
                  "description": "Zip code or equivalent.",
                  "nullable": true
                },
                "country": {
                  "type": "string",
                  "example": "US",
                  "description": "country code according to ISO 3166-1 alpha-2.",
                  "nullable": true
                },
                "latitude": {
                  "type": "string",
                  "example": "40.759211",
                  "nullable": true
                },
                "longitude": {
                  "type": "string",
                  "example": "-73.984638",
                  "nullable": true
                }
              }
            }
          },
          "social_links": {
            "type": "array",
            "items": {
              "required": [
                "url"
              ],
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "example": "12345",
                  "nullable": true
                },
                "url": {
                  "type": "string",
                  "example": "https://www.twitter.com/apideck-io"
                },
                "type": {
                  "type": "string",
                  "example": "twitter",
                  "nullable": true
                }
              }
            }
          },
          "phone_numbers": {
            "type": "array",
            "items": {
              "required": [
                "number"
              ],
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "example": "12345",
                  "nullable": true
                },
                "number": {
                  "type": "string",
                  "example": "111-111-1111"
                },
                "type": {
                  "type": "string",
                  "x-graphql-type-name": "PhoneType",
                  "enum": [
                    "primary",
                    "secondary",
                    "home",
                    "office",
                    "mobile",
                    "assistant",
                    "fax",
                    "other"
                  ],
                  "example": "primary"
                }
              }
            }
          },
          "emails": {
            "type": "array",
            "items": {
              "required": [
                "email"
              ],
              "type": "object",
              "properties": {
                "id": {
                  "type": "string",
                  "example": "123"
                },
                "email": {
                  "type": "string",
                  "format": "email",
                  "example": "elon@musk.com"
                },
                "type": {
                  "type": "string",
                  "x-graphql-type-name": "EmailType",
                  "enum": [
                    "primary",
                    "secondary",
                    "work",
                    "personal",
                    "billing",
                    "other"
                  ],
                  "example": "primary"
                }
              }
            }
          },
          "custom_fields": {
            "type": "array",
            "items": {
              "type": "object",
              "required": [
                "id"
              ],
              "additionalProperties": false,
              "properties": {
                "id": {
                  "type": "string",
                  "example": "custom_technologies"
                },
                "value": {
                  "anyOf": [
                    {
                      "type": "string",
                      "example": "Uses Salesforce and Marketo",
                      "nullable": true
                    },
                    {
                      "type": "number",
                      "example": 10,
                      "nullable": true
                    },
                    {
                      "type": "boolean",
                      "example": true,
                      "nullable": true
                    },
                    {
                      "type": "array",
                      "items": {
                        "type": "string"
                      }
                    }
                  ]
                }
              }
            }
          },
          "tags": {
            "type": "array",
            "items": {
              "type": "string"
            },
            "example": [
              "New"
            ]
          },
          "updated_at": {
            "type": "string",
            "example": "2020-09-30T07:43:32.000Z",
            "readOnly": true
          },
          "created_at": {
            "type": "string",
            "example": "2020-09-30T07:43:32.000Z",
            "readOnly": true
          }
        }
      }
    },
    "meta": {
      "type": "object",
      "description": "Reponse metadata",
      "properties": {
        "items_on_page": {
          "type": "integer",
          "description": "Number of items returned in the data property of the response",
          "example": 50
        },
        "cursors": {
          "type": "object",
          "description": "Cursors to navigate to previous or next pages through the API",
          "properties": {
            "previous": {
              "type": "string",
              "description": "Cursor to navigate to the previous page of results through the API",
              "example": "em9oby1jcm06OnBhZ2U6OjE=",
              "nullable": true
            },
            "current": {
              "type": "string",
              "description": "Cursor to navigate to the current page of results through the API",
              "example": "em9oby1jcm06OnBhZ2U6OjI=",
              "nullable": true
            },
            "next": {
              "type": "string",
              "description": "Cursor to navigate to the next page of results through the API",
              "example": "em9oby1jcm06OnBhZ2U6OjM=",
              "nullable": true
            }
          }
        }
      }
    },
    "links": {
      "type": "object",
      "description": "Links to navigate to previous or next pages through the API",
      "properties": {
        "previous": {
          "type": "string",
          "description": "Link to navigate to the previous page through the API",
          "example": "https://unify.apideck.com/crm/companies?cursor=em9oby1jcm06OnBhZ2U6OjE%3D",
          "nullable": true
        },
        "current": {
          "type": "string",
          "description": "Link to navigate to the current page through the API",
          "example": "https://unify.apideck.com/crm/companies"
        },
        "next": {
          "type": "string",
          "description": "Link to navigate to the previous page through the API",
          "example": "https://unify.apideck.com/crm/companies?cursor=em9oby1jcm06OnBhZ2U6OjM",
          "nullable": true
        }
      }
    }
  }
} as const
