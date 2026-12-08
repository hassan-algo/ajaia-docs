// mammoth ships no type declarations; this covers the one call the importer makes.
declare module 'mammoth' {
  interface ConversionResult {
    value: string;
    messages: { type: string; message: string }[];
  }
  const mammoth: {
    convertToHtml(input: { buffer: Buffer }): Promise<ConversionResult>;
  };
  export default mammoth;
}
