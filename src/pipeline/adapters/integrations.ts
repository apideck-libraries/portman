// Execution and publishing consume exported artifacts independently of output plugins.
export interface CollectionArtifact {
  format: string
  file: string
}

export interface ExecutionAdapter {
  execute(artifact: CollectionArtifact): Promise<void>
}

export interface PublishingAdapter {
  publish(artifact: CollectionArtifact): Promise<void>
}

export class NewmanExecutionAdapter implements ExecutionAdapter {
  constructor(private run: (artifact: CollectionArtifact) => Promise<void>) {}

  execute(artifact: CollectionArtifact): Promise<void> {
    if (artifact.format !== 'postman') throw new Error('Newman requires a Postman collection')
    return this.run(artifact)
  }
}

export class PostmanPublishingAdapter implements PublishingAdapter {
  constructor(private publishCollection: (artifact: CollectionArtifact) => Promise<void>) {}

  publish(artifact: CollectionArtifact): Promise<void> {
    if (artifact.format !== 'postman') throw new Error('Postman sync requires a Postman collection')
    return this.publishCollection(artifact)
  }
}
