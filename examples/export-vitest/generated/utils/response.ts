export async function readJson(response: Response): Promise<any> {
  try { return await response.clone().json() }
  catch (error) { if (error instanceof SyntaxError) return undefined; throw error }
}
