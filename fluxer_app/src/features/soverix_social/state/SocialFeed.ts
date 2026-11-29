// SPDX-License-Identifier: AGPL-3.0-or-later

import {Logger} from '@app/features/platform/utils/AppLogger';
import {
	type CommentPolicy,
	SocialApi,
	SocialApiError,
	type SocialComment,
	type SocialConfig,
	type SocialPost,
	type SocialPostEdit,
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

class SocialFeedStore {
	posts: Array<SocialPost> = [];
	nextBefore: string | null = null;
	loading = false;
	loadingMore = false;
	loadedOnce = false;
	error: string | null = null;
	threads = new Map<string, PostThread>();
	openThreads = new Set<string>();
	private pollTimer: ReturnType<typeof setInterval> | null = null;
	private viewers = 0;

	constructor() {
		makeAutoObservable<SocialFeedStore, 'pollTimer' | 'viewers'>(
			this,
			{pollTimer: false, viewers: false},
			{autoBind: true},
		);
	}

	get config(): SocialConfig | null {
		return SocialAccess.current;
	}

	get hasMore(): boolean {
		return this.nextBefore !== null;
	}

	/** Called by the page on mount; returns the cleanup for unmount. */
	attach(): () => void {
		this.viewers += 1;
		if (!this.loadedOnce && !this.loading) {
			void this.reload();
		} else {
			void this.refresh();
		}
		if (this.pollTimer === null) {
			this.pollTimer = setInterval(() => {
				if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
				void this.refresh();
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

	loadConfig(): void {
		SocialAccess.ensure();
	}

	/** Replaces the feed with its first page. */
	async reload(): Promise<void> {
		if (SocialAccess.status === 'disabled') return;
		this.loading = true;
		this.error = null;
		this.loadConfig();
		try {
			const page = await SocialApi.feed(null, PAGE_SIZE);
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

	/** Polling: merges the newest page into the loaded feed without losing scrolled-in pages. */
	async refresh(): Promise<void> {
		if (this.loading || !this.loadedOnce || SocialAccess.status === 'disabled') return;
		try {
			const page = await SocialApi.feed(null, PAGE_SIZE);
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
			const page = await SocialApi.feed(this.nextBefore, PAGE_SIZE);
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

	async createPost(input: {
		body: string;
		mediaIds: ReadonlyArray<string>;
		commentPolicy: CommentPolicy;
	}): Promise<void> {
		const post = await SocialApi.createPost({
			body: input.body,
			media_ids: input.mediaIds,
			comment_policy: input.commentPolicy,
		});
		runInAction(() => {
			this.posts = [post, ...this.posts.filter((existing) => existing.id !== post.id)];
		});
	}

	/** Saves an edit and shows the server's version (with `edited_at`) in place. */
	async editPost(postId: string, edit: SocialPostEdit): Promise<SocialPost> {
		let post: SocialPost;
		try {
			post = await SocialApi.editPost(postId, edit);
		} catch (error) {
			this.handleUnavailable(postId, error);
			throw error;
		}
		runInAction(() => {
			this.posts = this.posts.map((existing) => (existing.id === postId ? post : existing));
		});
		return post;
	}

	async deletePost(postId: string): Promise<void> {
		await SocialApi.deletePost(postId);
		runInAction(() => {
			this.removePost(postId);
		});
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
			throw error;
		}
		await Promise.all([this.thread(postId).load(), this.reloadPost(postId)]);
	}

	async deleteComment(postId: string, commentId: string): Promise<void> {
		await SocialApi.deleteComment(commentId);
		await Promise.all([this.thread(postId).load(), this.reloadPost(postId)]);
	}

	/** Refetches one post for exact counts; drops it if it is gone or no longer visible. */
	async reloadPost(postId: string): Promise<void> {
		try {
			const post = await SocialApi.getPost(postId);
			runInAction(() => {
				this.posts = this.posts.map((existing) => (existing.id === postId ? post : existing));
			});
		} catch (error) {
			this.handleUnavailable(postId, error);
		}
	}

	private handleUnavailable(postId: string, error: unknown): void {
		if (error instanceof SocialApiError && error.code === 'POST_UNAVAILABLE') {
			runInAction(() => this.removePost(postId));
		}
	}

	private removePost(postId: string): void {
		this.posts = this.posts.filter((post) => post.id !== postId);
		this.threads.delete(postId);
		this.openThreads.delete(postId);
	}

	private patchPost(postId: string, patch: Partial<SocialPost>): void {
		runInAction(() => {
			this.posts = this.posts.map((post) => (post.id === postId ? {...post, ...patch} : post));
		});
	}
}

export const SocialFeed = new SocialFeedStore();
