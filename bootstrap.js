var ZoteroAIReply;
var preferencePaneRegistered = false;

function log(msg) {
	Zotero.debug("Zotero AI Reply: " + msg);
}

function install() {
	log("Installed");
}

async function startup({ id, version, rootURI }) {
	log("Starting v0.1.1 inline-reply desktop-aligned build");

	Zotero.PreferencePanes.register({
		pluginID: "zotero-ai-reply@eginez.com",
		src: rootURI + "preferences.xhtml",
	});
	preferencePaneRegistered = true;

	Services.scriptloader.loadSubScript(rootURI + "zotero-ai-reply.js");
	ZoteroAIReply.init({ id, version, rootURI });
	ZoteroAIReply.addToAllWindows();
}

function onMainWindowLoad({ window }) {
	ZoteroAIReply.addToWindow(window);
}

function onMainWindowUnload({ window }) {
	ZoteroAIReply.removeFromWindow(window);
}

function shutdown() {
	log("Shutting down");
	if (preferencePaneRegistered) {
		Zotero.PreferencePanes.unregister("zotero-ai-reply@eginez.com");
		preferencePaneRegistered = false;
	}
	if (ZoteroAIReply) {
		ZoteroAIReply.removeFromAllWindows();
		ZoteroAIReply = undefined;
	}
}

function uninstall() {
	log("Uninstalled");
}
