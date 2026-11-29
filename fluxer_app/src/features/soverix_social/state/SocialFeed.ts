// SPDX-License-Identifier: AGPL-3.0-or-later

import {Logger} from '@app/features/platform/utils/AppLogger';
import {
	type CommentPolicy,
	SocialApi,
	SocialApiError,
	type SocialComment,
	type SocialConfig,
	type SocialFeedScope,
	type SocialMe,
	type SocialPollInput,
	type SocialPost,
	type SocialPostEdit,
	type SocialPostPage,
	type SocialVisibility,
} from '@app/features/soverix_social/api/SocialApi';
import {SocialAccess} from '@app/features/soverix_social/state/SocialAccess';
import {SocialUsers} from '@app/features/soverix_social/state/SocialUsers';
import {makeAutoObservable, runInAction} from 'mobx';

const logger = new Logger('SocialFeed');
const PAGE_SIZE = 20;
const POLL_INTERVAL_MS = 60_000;

function errorCode(error: unknown): string {
	const code = error instanceof SocialApiError ? error.code : 'UNKNOWN';
	if (code === 'SOCIAL_NOT_ENABLED') {
		SocialAccess.markDisabled();
	}
	return code;
}

function commentAuthors(comments: ReadonlyArray<SocialComment>): Array<string | null> {
	return comments.flatMap((comment) => [comment.author_id, ...(comment.replies ?? []).map((reply) => reply.author_id)]);
}

/** Comments of one post: top level with embedded replies, plus replies loaded on demand. */
export class PostThread {
	comments: Array<SocialComment> = [];
	nextAfter: string | null = null;
	loading = false;
	loaded = false;
	error: string | null = null;
	/** Extra replies fetched with "show more", keyed by parent comment id. */
	extraReplies = new Map<string, {replies: Array<SocialComment>; nextAfter: string | null; loading: boolean}>();

	constructor(public readonly postId: string) {
		makeAutoObservable(this, {postId: false}, {autoBind: true});
	}

	async load(): Promise<void> {
		this.loading = true;
		this.error = null;
		try {
			const page = await SocialApi.comments(this.postId, {limit: 50});
			SocialUsers.ensure(commentAuthors(page.comments));
			runInAction(() => {
				this.comments = [...page.comments];
				this.nextAfter = page.next_after;
				this.extraReplies.clear();
				this.loaded = true;
			});
		} catch (error) {
			runInAction(() => {
				this.error = errorCode(error);
			});
		} finally {
			runInAction(() => {
				this.loading = false;
			});
		}
	}

	async loadMore(): Promise<void> {
		if (this.loading || this.nextAfter === null) return;
		this.loading = true;
		try {
			const page = await SocialApi.comments(this.postId, {after: this.nextAfter, limit: 50});
			SocialUsers.ensure(commentAuthors(page.comments));
			runInAction(() => {
				const known = new Set(this.comments.map((comment) => comment.id));
				this.comments.push(...page.comments.filter((comment) => !known.has(comment.id)));
				this.nextAfter = page.next_after;
			});
		} catch (error) {
			runInAction(() => {
				this.error = errorCode(error);
			});
		} finally {
			runInAction(() => {
				this.loading = false;
			});
		}
	}

	/** Loads the replies after the ones already shown for `parent`. */
	async loadMoreReplies(parent: SocialComment): Promise<void> {
		const entry = this.extraReplies.get(parent.id) ?? {replies: [], nextAfter: null, loading: false};
		if (entry.loading) return;
		const shown = [...(parent.replies ?? []), ...entry.replies];
		const after = entry.nextAfter ?? shown[shown.length - 1]?.id ?? null;
		this.extraReplies.set(parent.id, {...entry, loading: true});
		try {
			const page = await SocialApi.comments(this.postId, {parentId: parent.id, after, limit: 50});
			SocialUsers.ensure(page.comments.map((reply) => reply.author_id));
			runInAction(() => {
				this.extraReplies.set(parent.id, {
					replies: [...entry.replies, ...page.comments],
					nextAfter: page.next_after,
					loading: false,
				});
			});
		} catch (error) {
			logger.warn('Failed to load replies', error);
			runInAction(() => {
				this.extraReplies.set(parent.id, {...entry, loading: false});
			});
		}
	}

	repliesShown(parent: SocialComment): number {
		return (parent.replies?.length ?? 0) + (this.extraReplies.get(parent.id)?.replies.length ?? 0);
	}
}

/** A paged list of posts, newest first: the friends feed or one user's wall. */
export class PostList {
	posts: Array<SocialPost> = [];
	nextBefore: string | null = null;
	loading = false;
	loadingMore = false;
	loadedOnce = false;
	error: string | null = null;

	constructor(private readonly fetchPage: (before: string | null) => Promise<SocialPostPage>) {
		makeAutoObservable<PostList, 'fetchPage'>(this, {fetchPage: false}, {autoBind: true});
	}

	get hasMore(): boolean {
		return this.nextBefore !== null;
	}

	/** Replaces the list with its first page. */
	async reload(): Promise<void> {
		if (SocialAccess.status === 'disabled') return;
		this.loading = true;
		this.error = null;
		try {
			const page = await this.fetchPage(null);
			SocialUsers.ensure(page.posts.map((post) => post.author_id));
			runInAction(() => {
				this.posts = [...page.posts];
				this.nextBefore = page.next_before;
				this.loadedOnce = true;
			});
		} catch (error) {
			runInAction(() => {
				this.error = errorCode(error);
			});
		} finally {
			runInAction(() => {
				this.loading = false;
			});
		}
	}

	/** Polling: merges the newest page into the loaded list without losing scrolled-in pages. */
	async refresh(): Promise<void> {
		if (this.loading || !this.loadedOnce || SocialAccess.status === 'disabled') return;
		try {
			const page = await this.fetchPage(null);
			SocialUsers.ensure(page.posts.map((post) => post.author_id));
			runInAction(() => {
				const fresh = new Map(page.posts.map((post) => [post.id, post]));
				const oldestFresh = page.posts[page.posts.length - 1]?.id;
				const kept = this.posts.filter((post) => {
					if (fresh.has(post.id)) return false;
					// Inside the fresh page's range but missing: deleted or no longer visible.
					return oldestFresh !== undefined && BigInt(post.id) < BigInt(oldestFresh);
				});
				this.posts = page.posts.length === 0 ? [] : [...page.posts, ...kept];
				if (page.posts.length === 0) this.nextBefore = null;
				this.error = null;
			});
		} catch (error) {
			errorCode(error);
			logger.warn('Social refresh failed', error);
		}
	}

	async loadMore(): Promise<void> {
		if (this.loadingMore || this.nextBefore === null) return;
		this.loadingMore = true;
		try {
			const page = await this.fetchPage(this.nextBefore);
			SocialUsers.ensure(page.posts.map((post) => post.author_id));
			runInAction(() => {
				const known = new Set(this.posts.map((post) => post.id));
				this.posts.push(...page.posts.filter((post) => !known.has(post.id)));
				this.nextBefore = page.next_before;
			});
		} catch (error) {
			runInAction(() => {
				this.error = errorCode(error);
			});
		} finally {
			runInAction(() => {
				this.loadingMore = false;
			});
		}
	}

	prepend(post: SocialPost): void {
		this.posts = [post, ...this.posts.filter((existing) => existing.id !== post.id)];
	}

	map(update: (post: SocialPost) => SocialPost | null): void {
		this.posts = this.posts.flatMap((post) => update(post) ?? []);
	}
}

/** The single-post view (`/channels/@social?post=<id>`, the target of "Copy link"). */
export class SinglePost {
	post: SocialPost | null = null;
	loading = false;
	/** Deleted, blocked or not visible to this viewer. */
	unavailable = false;
	error: string | null = null;

	constructor(public readonly postId: string) {
		makeAutoObservable(this, {postId: false}, {autoBind: true});
	}

	async load(): Promise<void> {
		if (SocialAccess.status === 'disabled') return;
		this.loading = true;
		this.error = null;
		try {
			const post = await SocialApi.getPost(this.postId);
			SocialUsers.ensure([post.author_id]);
			runInAction(() => {
				this.post = post;
				this.unavailable = false;
			});
		} catch (error) {
			runInAction(() => {
				const code = errorCode(error);
				if (code === 'POST_UNAVAILABLE') {
					this.post = null;
					this.unavailable = true;
				} else {
					this.error = code;
				}
			});
		} finally {
			runInAction(() => {
				this.loading = false;
			});
		}
	}
}

class SocialFeedStore {
	readonly lists: Record<SocialFeedScope, PostList> = {
		everyone: new PostList((before) => SocialApi.feed('everyone', before, PAGE_SIZE)),
		friends: new PostList((before) => SocialApi.feed('friends', before, PAGE_SIZE)),
	};
	/** Null until GET /me told the saved choice. */
	scope: SocialFeedScope | null = null;
	/** The viewer's rights (admin, Everyone posting, posting ban) and preferences. */
	me: SocialMe | null = null;
	meError = false;
	/** The wall shown by `?user=<id>`; kept while the same user stays open. */
	wall: {userId: string; list: PostList} | null = null;
	single: SinglePost | null = null;
	threads = new Map<string, PostThread>();
	openThreads = new Set<string>();
	private pollTimer: ReturnType<typeof setInterval> | null = null;
	private viewers = 0;

	constructor() {
		makeAutoObservable<SocialFeedStore, 'pollTimer' | 'viewers'>(
			this,
			{lists: false, pollTimer: false, viewers: false},
			{autoBind: true},
		);
	}

	get config(): SocialConfig | null {
		return SocialAccess.current;
	}

	/** The list of the selected tab (Everyone until the saved choice is known). */
	get feed(): PostList {
		return this.lists[this.scope ?? 'everyone'];
	}

	async loadMe(): Promise<void> {
		try {
			const me = await SocialApi.me();
			runInAction(() => {
				this.me = me;
				this.meError = false;
				if (this.scope === null) this.scope = me.preferences.default_feed;
			});
		} catch (error) {
			errorCode(error);
			logger.warn('Social /me failed', error);
			runInAction(() => {
				this.meError = true;
				// Older services have no /me: stay on the default tab.
				if (this.scope === null) this.scope = 'everyone';
			});
		}
	}

	/** Switches the tab and saves it as the default for the next visit. */
	setScope(scope: SocialFeedScope): void {
		if (this.scope === scope) return;
		this.scope = scope;
		const list = this.lists[scope];
		void (list.loadedOnce ? list.refresh() : list.reload());
		SocialApi.setPreferences({default_feed: scope})
			.then((preferences) =>
				runInAction(() => {
					if (this.me) this.me = {...this.me, preferences};
				}),
			)
			.catch((error: unknown) => logger.warn('Saving the feed choice failed', error));
	}

	/** Called by the page on mount; returns the cleanup for unmount. */
	attach(): () => void {
		this.viewers += 1;
		if (this.scope === null) {
			// The saved tab decides which list loads first.
			void this.loadMe().then(() => void this.feed.reload());
		} else {
			void this.loadMe();
			void (this.feed.loadedOnce ? this.feed.refresh() : this.feed.reload());
		}
		if (this.pollTimer === null) {
			this.pollTimer = setInterval(() => {
				if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
				void this.feed.refresh();
				void this.wall?.list.refresh();
			}, POLL_INTERVAL_MS);
		}
		return () => {
			this.viewers -= 1;
			if (this.viewers <= 0 && this.pollTimer !== null) {
				clearInterval(this.pollTimer);
				this.pollTimer = null;
			}
		};
	}

	/** Opens (or refreshes) a user's wall. */
	showWall(userId: string): PostList {
		if (this.wall?.userId === userId) {
			void (this.wall.list.loadedOnce ? this.wall.list.refresh() : this.wall.list.reload());
			return this.wall.list;
		}
		const list = new PostList((before) => SocialApi.wall(userId, before, PAGE_SIZE));
		this.wall = {userId, list};
		void list.reload();
		return list;
	}

	/** Opens a single post with its comments. */
	showSingle(postId: string): SinglePost {
		if (this.single?.postId !== postId) {
			this.single = new SinglePost(postId);
		}
		void this.single.load();
		if (!this.openThreads.has(postId)) this.toggleThread(postId);
		return this.single;
	}

	async createPost(input: {
		visibility: SocialVisibility;
		body: string;
		mediaIds: ReadonlyArray<string>;
		commentPolicy: CommentPolicy;
		poll: SocialPollInput | null;
	}): Promise<void> {
		let post: SocialPost;
		try {
			post = await SocialApi.createPost({
				visibility: input.visibility,
				body: input.body,
				media_ids: input.mediaIds,
				comment_policy: input.commentPolicy,
				poll: input.poll,
			});
		} catch (error) {
			this.handleBanned(error);
			throw error;
		}
		runInAction(() => {
			this.lists.everyone.prepend(post);
			this.lists.friends.prepend(post);
			if (this.wall?.userId === post.author_id) this.wall.list.prepend(post);
		});
	}

	/** Saves an edit and shows the server's version (with `edited_at`) in place. */
	async editPost(postId: string, edit: SocialPostEdit): Promise<SocialPost> {
		return await this.withPostResult(postId, () => SocialApi.editPost(postId, edit));
	}

	async deletePost(postId: string): Promise<void> {
		await SocialApi.deletePost(postId);
		runInAction(() => {
			this.removePost(postId);
		});
	}

	async vote(postId: string, pollId: string, optionIds: ReadonlyArray<string>): Promise<SocialPost> {
		return await this.withPostResult(postId, () => SocialApi.vote(pollId, optionIds));
	}

	async unvote(postId: string, pollId: string): Promise<SocialPost> {
		return await this.withPostResult(postId, () => SocialApi.unvote(pollId));
	}

	async closePoll(postId: string, pollId: string): Promise<SocialPost> {
		return await this.withPostResult(postId, () => SocialApi.closePoll(pollId));
	}

	async toggleLike(post: SocialPost): Promise<void> {
		const liked = !post.liked_by_me;
		// Optimistic; corrected by the server's count.
		this.patchPost(post.id, {liked_by_me: liked, like_count: Math.max(0, post.like_count + (liked ? 1 : -1))});
		try {
			const result = liked ? await SocialApi.like(post.id) : await SocialApi.unlike(post.id);
			this.patchPost(post.id, {liked_by_me: result.liked, like_count: result.like_count});
		} catch (error) {
			this.patchPost(post.id, {liked_by_me: post.liked_by_me, like_count: post.like_count});
			this.handleUnavailable(post.id, error);
			throw error;
		}
	}

	thread(postId: string): PostThread {
		let thread = this.threads.get(postId);
		if (!thread) {
			thread = new PostThread(postId);
			this.threads.set(postId, thread);
		}
		return thread;
	}

	toggleThread(postId: string): void {
		if (this.openThreads.has(postId)) {
			this.openThreads.delete(postId);
			return;
		}
		this.openThreads.add(postId);
		const thread = this.thread(postId);
		if (!thread.loaded && !thread.loading) void thread.load();
	}

	async addComment(postId: string, body: string, parentId: string | null): Promise<void> {
		try {
			await SocialApi.createComment(postId, body, parentId);
		} catch (error) {
			this.handleUnavailable(postId, error);
			this.handleBanned(error);
			throw error;
		}
		await Promise.all([this.thread(postId).load(), this.reloadPost(postId)]);
	}

	async deleteComment(postId: string, commentId: string): Promise<void> {
		await SocialApi.deleteComment(commentId);
		await Promise.all([this.thread(postId).load(), this.reloadPost(postId)]);
	}

	/** Admin: deletes anyone's post. */
	async moderatorDeletePost(postId: string): Promise<void> {
		await SocialApi.mod.deletePost(postId);
		runInAction(() => this.removePost(postId));
	}

	/** Admin: deletes anyone's comment. */
	async moderatorDeleteComment(postId: string, commentId: string): Promise<void> {
		await SocialApi.mod.deleteComment(commentId);
		await Promise.all([this.thread(postId).load(), this.reloadPost(postId)]);
	}

	/** Refetches one post for exact counts; drops it if it is gone or no longer visible. */
	async reloadPost(postId: string): Promise<void> {
		try {
			const post = await SocialApi.getPost(postId);
			runInAction(() => this.replacePost(post));
		} catch (error) {
			this.handleUnavailable(postId, error);
		}
	}

	/** Runs a call that answers with the updated post, and shows it everywhere the post is listed. */
	private async withPostResult(postId: string, call: () => Promise<SocialPost>): Promise<SocialPost> {
		let post: SocialPost;
		try {
			post = await call();
		} catch (error) {
			this.handleUnavailable(postId, error);
			this.handleBanned(error);
			throw error;
		}
		runInAction(() => this.replacePost(post));
		return post;
	}

	/** A ban set while the page is open: fetch /me so the composer shows it. */
	private handleBanned(error: unknown): void {
		if (error instanceof SocialApiError && error.code === 'POSTING_BANNED') void this.loadMe();
	}

	private handleUnavailable(postId: string, error: unknown): void {
		if (error instanceof SocialApiError && error.code === 'POST_UNAVAILABLE') {
			runInAction(() => this.removePost(postId));
		}
	}

	private eachList(update: (post: SocialPost) => SocialPost | null): void {
		this.lists.everyone.map(update);
		this.lists.friends.map(update);
		this.wall?.list.map(update);
		if (this.single?.post) {
			const next = update(this.single.post);
			this.single.post = next;
			if (next === null) this.single.unavailable = true;
		}
	}

	private replacePost(post: SocialPost): void {
		this.eachList((existing) => (existing.id === post.id ? post : existing));
	}

	private removePost(postId: string): void {
		this.eachList((post) => (post.id === postId ? null : post));
		this.threads.delete(postId);
		this.openThreads.delete(postId);
	}

	private patchPost(postId: string, patch: Partial<SocialPost>): void {
		runInAction(() => {
			this.eachList((post) => (post.id === postId ? {...post, ...patch} : post));
		});
	}
}

export const SocialFeed = new SocialFeedStore();
