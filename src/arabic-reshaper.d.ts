declare module 'arabic-reshaper' {
  interface ArabicReshaperModule {
    convertArabic(input: string): string;
    convertArabicBack?(input: string): string;
  }
  const ArabicReshaper: ArabicReshaperModule;
  export default ArabicReshaper;
}
