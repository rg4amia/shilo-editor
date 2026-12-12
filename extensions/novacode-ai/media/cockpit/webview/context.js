/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/
/** Marks an element as new once: returns the class that plays the appearance animation. */
export function rise(ctx, key) {
    if (ctx.seen.has(key)) {
        return '';
    }
    ctx.seen.add(key);
    return ' sh-rise';
}
