/*
 * In the Claude app there is no server, so automatic clips, AI voices and
 * YouTube upload aren't available here. build.mjs swaps this in for
 * components/ekadashi-cloud.js.
 */
const notHere = () => { throw new Error("This works in the hosted studio, with your own keys on its server."); };

export async function cloudStatus() { return { hosted: false }; }
export const unlock = notHere;
export const startClip = notHere;
export const checkClip = notHere;
export const voiceList = notHere;
export const makeVoice = notHere;
export const ytConnectUrl = () => "#";
export const ytToken = notHere;
export const ytDisconnect = async () => {};
