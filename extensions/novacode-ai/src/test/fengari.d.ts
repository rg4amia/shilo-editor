declare module 'fengari' {
	const fengari: {
		readonly lua: any;
		readonly lauxlib: any;
		readonly lualib: any;
		to_luastring(s: string): Uint8Array;
	};
	export default fengari;
}
