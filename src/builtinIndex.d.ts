declare module 'virtual:builtin-index' {
  const index: Record<string, readonly (readonly [string, string])[]>;
  export default index;
}
