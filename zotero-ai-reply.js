var ZoteroAIReply = {
	id: null,
	version: null,
	rootURI: null,
	initialized: false,
	addedElementIDs: [],
	prefix: "extensions.zotero-ai-reply.",

	init({ id, version, rootURI }) {
		if (this.initialized) {
			return;
		}
		this.id = id;
		this.version = version;
		this.rootURI = rootURI;
		this.initialized = true;
	},

	log(msg) {
		Zotero.debug("Zotero AI Reply: " + msg);
	},

	addToWindow(window) {
		let doc = window.document;

		let toolsPopup = doc.getElementById("menu_ToolsPopup");
		if (toolsPopup && !doc.getElementById("zotero-ai-reply-tools-separator")) {
			let separator = doc.createXULElement("menuseparator");
			separator.id = "zotero-ai-reply-tools-separator";
			toolsPopup.appendChild(separator);
			this.storeAddedElement(separator);

			let item = doc.createXULElement("menuitem");
			item.id = "zotero-ai-reply-answer-tools";
			item.setAttribute("label", "Answer Annotations");
			item.addEventListener("command", () => {
				this.answerSelectedPaper(window).catch((err) => this.handleError(window, err));
			});
			toolsPopup.appendChild(item);
			this.storeAddedElement(item);
		}

		let itemMenu = doc.getElementById("zotero-itemmenu");
		if (itemMenu && !doc.getElementById("zotero-ai-reply-item-separator")) {
			let separator = doc.createXULElement("menuseparator");
			separator.id = "zotero-ai-reply-item-separator";
			itemMenu.appendChild(separator);
			this.storeAddedElement(separator);

			let item = doc.createXULElement("menuitem");
			item.id = "zotero-ai-reply-answer-item";
			item.setAttribute("label", "Answer Annotations");
			item.addEventListener("command", () => {
				this.answerSelectedPaper(window).catch((err) => this.handleError(window, err));
			});
			itemMenu.appendChild(item);
			this.storeAddedElement(item);
		}
	},

	addToAllWindows() {
		for (let win of Zotero.getMainWindows()) {
			if (!win.ZoteroPane) {
				continue;
			}
			this.addToWindow(win);
		}
	},

	removeFromWindow(window) {
		let doc = window.document;
		for (let id of this.addedElementIDs) {
			doc.getElementById(id)?.remove();
		}
	},

	removeFromAllWindows() {
		for (let win of Zotero.getMainWindows()) {
			if (!win.ZoteroPane) {
				continue;
			}
			this.removeFromWindow(win);
		}
	},

	storeAddedElement(elem) {
		if (!elem.id) {
			throw new Error("Element must have an id");
		}
		if (!this.addedElementIDs.includes(elem.id)) {
			this.addedElementIDs.push(elem.id);
		}
	},

	async answerSelectedPaper(window) {
		let progressWin = new Zotero.ProgressWindow({ window, closeOnClick: false });
		progressWin.changeHeadline("AI Reply: Preparing annotations...");
		progressWin.show();
		let progressItem = new progressWin.ItemProgress("attachmentPDF", "Starting");
		progressItem.setProgress(5);

		this.log("Answer flow started");
		this.log("Using direct annotationComment + saveTx writeback");
		try {
			let settings = this.getSettings();
			this.validateSettings(settings);
			this.log("Settings validated for model " + settings.model + " at " + settings.endpointUrl);
			progressWin.changeHeadline("AI Reply: Reading annotations...");
			progressItem.setText("Validating settings");
			progressItem.setProgress(10);

			let selection = this.resolveSelectedPaper();
			this.log("Resolved selection: paper=" + selection.paper.key + " attachment=" + selection.attachment.key);
			let annotations = await this.getCommentedAnnotations(selection.attachment);
			this.log("Found " + annotations.length + " commented annotations");
			if (!annotations.length) {
				throw new Error("The selected paper does not have any commented PDF annotations.");
			}

			progressItem.setText("Found " + annotations.length + " commented annotations");
			progressItem.setProgress(20);

			let promptContext = await this.buildPromptContext(selection.paper, selection.attachment, annotations, settings);
			this.log("Built prompt context with mode " + promptContext.contextMode + " and prompt length " + promptContext.prompt.length);
			progressWin.changeHeadline("AI Reply: Querying model...");
			progressItem.setText("Sending prompt to model");
			progressItem.setProgress(40);

			let rawResponse = await this.callModel(settings, promptContext.prompt);
			this.log("Received model response with length " + rawResponse.length);
			let parsed = this.parseAnswers(rawResponse);
			this.log("Parsed model response with " + parsed.answers.length + " answers");
			progressWin.changeHeadline("AI Reply: Writing inline replies...");
			progressItem.setText("Updating annotation comments");
			progressItem.setProgress(70);

			let answerEntries = annotations.map((annotation) => {
				let entry = parsed.answers.find((answer) => answer && answer.annotationKey === annotation.key) || {};
				return {
					annotation,
					answer: entry.answer || "No answer returned for this annotation.",
				};
			});

			await this.upsertAnnotationReplies(selection.attachment, answerEntries, (completed, total, annotation) => {
				let percent = 70 + Math.round((completed / total) * 30);
				let page = annotation && annotation.pageLabel ? annotation.pageLabel : "?";
				progressItem.setText("Updated page " + page + " (" + completed + "/" + total + ")");
				progressItem.setProgress(percent);
			});
			this.log("Inline annotation replies upserted successfully");
			progressItem.setText("Finished");
			progressItem.setProgress(100);
			progressWin.changeHeadline("AI Reply: Done");
			progressWin.startCloseTimer(4000);

			Services.prompt.alert(window, "Zotero AI Reply", "Updated inline replies on the selected PDF annotations.");
		}
		catch (err) {
			progressItem.setText(err && err.message ? err.message : String(err));
			progressItem.setError();
			progressWin.changeHeadline("AI Reply: Failed");
			progressWin.startCloseTimer(8000);
			throw err;
		}
	},

	resolveSelectedPaper() {
		let pane = Zotero.getActiveZoteroPane();
		let items = pane?.getSelectedItems() || [];
		if (items.length !== 1) {
			throw new Error("Select exactly one paper or PDF attachment.");
		}

		let item = items[0];
		if (item.isAttachment()) {
			if (item.attachmentContentType !== "application/pdf") {
				throw new Error("Select a regular paper item or a PDF attachment.");
			}
			let parent = item.parentItem;
			if (!parent || !parent.isRegularItem()) {
				throw new Error("The selected PDF attachment does not have a regular parent item.");
			}
			return { paper: parent, attachment: item };
		}

		if (!item.isRegularItem()) {
			throw new Error("Select a regular paper item or a PDF attachment.");
		}

		let attachments = item.getAttachments().map((id) => Zotero.Items.get(id)).filter(Boolean);
		let pdf = attachments.find((attachment) => attachment.attachmentContentType === "application/pdf");
		if (!pdf) {
			throw new Error("The selected paper does not have a PDF attachment.");
		}

		return { paper: item, attachment: pdf };
	},

	async getCommentedAnnotations(attachment) {
			let annotations = attachment.getAnnotations()
			.filter((annotation) => annotation && this.extractUserComment(annotation.annotationComment))
			.map((annotation) => ({
				key: annotation.key,
				type: annotation.annotationType || "annotation",
				pageLabel: annotation.annotationPageLabel || "",
				text: annotation.annotationText || "",
				comment: this.extractUserComment(annotation.annotationComment),
				sortIndex: annotation.annotationSortIndex || "",
				tags: annotation.getTags().map((tag) => tag.tag).filter(Boolean),
			}))
			.sort((a, b) => a.sortIndex.localeCompare(b.sortIndex));
		return annotations;
	},

	async buildPromptContext(paper, attachment, annotations, settings) {
		this.log("Loading paper metadata and full text");
		let metadata = this.buildPaperMetadata(paper);
		let fullText = "";
		try {
			fullText = (await attachment.attachmentText) || "";
			this.log("Loaded attachment text with length " + fullText.length);
		}
		catch (err) {
			this.log("Failed to load attachment full text: " + err);
		}

		let basePrompt = this.buildUserPrompt(metadata, annotations, "");
		let estimatedContextChars = Math.max(4000, settings.estimatedContextTokens * 4);
		let reservedChars = Math.max(6000, (settings.maxOutputTokens * 4) + 4000);
		let availablePaperChars = Math.max(4000, estimatedContextChars - reservedChars - basePrompt.length);

		let paperText = fullText;
		let contextMode = "full-paper";
		if (paperText.length > availablePaperChars) {
			paperText = paperText.slice(0, availablePaperChars);
			contextMode = "truncated-start";
		}

		let prompt = this.buildUserPrompt(metadata, annotations, paperText);
		return { prompt, contextMode };
	},

	buildPaperMetadata(paper) {
		let creators = [];
		if (typeof paper.getCreatorsJSON === "function") {
			creators = paper.getCreatorsJSON();
		}
		let authors = creators.map((creator) => creator.name || [creator.firstName, creator.lastName].filter(Boolean).join(" ")).filter(Boolean);
		return {
			title: paper.getDisplayTitle(),
			authors,
			year: paper.getField("year") || "",
			abstractNote: paper.getField("abstractNote") || "",
			publicationTitle: paper.getField("publicationTitle") || paper.getField("proceedingsTitle") || paper.getField("conferenceName") || "",
			DOI: paper.getField("DOI") || "",
			url: paper.getField("url") || "",
		};
	},

	buildUserPrompt(metadata, annotations, paperText) {
		let annotationLines = annotations.map((annotation) => {
			return [
				"Annotation Key: " + annotation.key,
				"Page: " + (annotation.pageLabel || "unknown"),
				"Type: " + annotation.type,
				"Tags: " + ((annotation.tags && annotation.tags.length) ? annotation.tags.join(", ") : "(none)"),
				"Highlighted Text: " + (annotation.text || ""),
				"Question: " + annotation.comment,
			].join("\n");
		}).join("\n\n---\n\n");

		return [
			"Paper Metadata",
			"Title: " + metadata.title,
			"Authors: " + (metadata.authors.join(", ") || ""),
			"Year: " + metadata.year,
			"Venue: " + metadata.publicationTitle,
			"DOI: " + metadata.DOI,
			"URL: " + metadata.url,
			"Abstract: " + metadata.abstractNote,
			"",
			"Commented Annotations",
			annotationLines,
			"",
			"Paper Text",
			paperText,
		].join("\n");
	},

	async callModel(settings, userPrompt) {
		let url = this.buildChatCompletionsURL(settings.endpointUrl);
		this.log("Sending model request to " + url + " with timeout " + settings.timeoutMs + " ms");
		let headers = {
			"Content-Type": "application/json",
			...settings.extraHeaders,
		};
		if (settings.apiKey) {
			headers.Authorization = "Bearer " + settings.apiKey;
		}

		let body = {
			model: settings.model,
			temperature: settings.temperature,
			max_tokens: settings.maxOutputTokens,
			messages: [
				{
					role: "system",
					content: [
						"You are a careful research assistant answering questions about one academic paper.",
						"Answer every commented annotation question using the paper context provided.",
						"Use annotation tags as hints for intent or topic, but do not overfit to them.",
						"Be concise, precise, and admit uncertainty when the paper does not support a claim.",
						"Return JSON only with this exact shape:",
						'{"answers":[{"annotationKey":"KEY","page":"PAGE","tags":["TAG"],"question":"QUESTION","answer":"ANSWER"}]}',
					].join(" "),
				},
				{
					role: "user",
					content: userPrompt,
				},
			],
		};

		try {
			let response = await Zotero.HTTP.request("POST", url, {
				headers,
				body: JSON.stringify(body),
				responseType: "json",
				timeout: settings.timeoutMs,
			});
			this.log("Model request completed with HTTP " + response.status);
			let json = response.response;
			return this.extractMessageContent(json);
		}
		catch (err) {
			this.log("Model request failed: " + (err && err.message ? err.message : String(err)));
			if (err instanceof Zotero.HTTP.TimeoutException) {
				throw new Error("Model request timed out.");
			}

			if (err instanceof Zotero.HTTP.UnexpectedStatusException) {
				let errorText = "";
				try {
					errorText = err.xmlhttp.responseText || JSON.stringify(err.xmlhttp.response || {});
				}
				catch (e) {}
				throw new Error("Model request failed (" + err.status + "): " + errorText);
			}

			throw err;
		}
	},

	extractMessageContent(json) {
		let content = json?.choices?.[0]?.message?.content;
		if (typeof content === "string") {
			return content;
		}
		if (Array.isArray(content)) {
			return content.map((part) => part?.text || "").join("\n");
		}
		throw new Error("Model response did not contain a chat message.");
	},

	parseAnswers(rawContent) {
		let parsed = this.extractJSONObject(rawContent);
		if (!parsed || !Array.isArray(parsed.answers)) {
			throw new Error("Model response was not valid JSON with an answers array.");
		}
		return parsed;
	},

	extractJSONObject(text) {
		let cleaned = text.trim();
		if (cleaned.startsWith("```")) {
			cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
		}
		try {
			return JSON.parse(cleaned);
		}
		catch (err) {}

		let start = cleaned.indexOf("{");
		let end = cleaned.lastIndexOf("}");
		if (start !== -1 && end !== -1 && end > start) {
			return JSON.parse(cleaned.slice(start, end + 1));
		}
		return null;
	},

	extractUserComment(comment) {
		let value = (comment || "").trim();
		if (!value) {
			return "";
		}

		let marker = "\n\nAI Reply:";
		let markerIndex = value.indexOf(marker);
		if (markerIndex === -1) {
			return value;
		}

		return value.slice(0, markerIndex).trim();
	},

	buildInlineReply(annotation, answer) {
		let userComment = this.extractUserComment(annotation.comment);
		if (!userComment) {
			return "AI Reply: " + answer.trim();
		}
		return userComment + "\n\nAI Reply: " + answer.trim();
	},

	async upsertAnnotationReplies(attachment, answerEntries, onProgress) {
		let total = answerEntries.length;
		let completed = 0;
		for (let { annotation, answer } of answerEntries) {
			let item = Zotero.Items.getByLibraryAndKey(attachment.libraryID, annotation.key);
			if (!item || !item.isAnnotation()) {
				completed++;
				if (onProgress) {
					onProgress(completed, total, annotation);
				}
				continue;
			}
			item.annotationComment = this.buildInlineReply(annotation, answer);
			await item.saveTx({ skipDateModifiedUpdate: true });
			completed++;
			if (onProgress) {
				onProgress(completed, total, annotation);
			}
		}
	},

	buildChatCompletionsURL(endpointUrl) {
		let normalized = endpointUrl.replace(/\/$/, "");
		if (normalized.endsWith("/chat/completions")) {
			return normalized;
		}
		return normalized + "/chat/completions";
	},

	getSettings() {
		return {
			endpointUrl: (this.getPref("endpointUrl", "") || "").trim(),
			model: (this.getPref("model", "") || "").trim(),
			apiKey: this.getPref("apiKey", "") || "",
			extraHeaders: this.parseExtraHeaders(this.getPref("extraHeadersJson", "") || ""),
			maxOutputTokens: parseInt(this.getPref("maxOutputTokens", 2000), 10) || 2000,
			temperature: parseFloat(this.getPref("temperature", "0.2")) || 0,
			timeoutMs: parseInt(this.getPref("timeoutMs", 120000), 10) || 120000,
			estimatedContextTokens: parseInt(this.getPref("estimatedContextTokens", 32000), 10) || 32000,
		};
	},

	validateSettings(settings) {
		if (!settings.endpointUrl) {
			throw new Error("Set Endpoint URL in Zotero AI Reply preferences first.");
		}
		if (!settings.model) {
			throw new Error("Set Model in Zotero AI Reply preferences first.");
		}
	},

	parseExtraHeaders(value) {
		if (!value.trim()) {
			return {};
		}
		let parsed = JSON.parse(value);
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			throw new Error("Extra Headers JSON must be an object.");
		}
		let headers = {};
		for (let [key, headerValue] of Object.entries(parsed)) {
			headers[key] = String(headerValue);
		}
		return headers;
	},

	getPref(key, fallback) {
		return Zotero.Prefs.get(this.prefix + key, true) ?? fallback;
	},

	escapeHtml(value) {
		return String(value)
			.replace(/&/g, "&amp;")
			.replace(/</g, "&lt;")
			.replace(/>/g, "&gt;")
			.replace(/\"/g, "&quot;")
			.replace(/'/g, "&#39;");
	},

	handleError(window, err) {
		this.log(String(err));
		Services.prompt.alert(window, "Zotero AI Reply", err && err.message ? err.message : String(err));
	},
};
