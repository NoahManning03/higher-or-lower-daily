import { PUZZLE_LENGTH } from './score.ts';
import type { Puzzle, PuzzlePost } from './select.ts';

/**
 * Original sample posts bundled with the app. Titles and scores are made up.
 * They are not Reddit posts, they have no authors, and they have no links.
 */
export const PRACTICE_POSTS: readonly PuzzlePost[] = [
  { id: 'sample-01', title: 'The corner bakery put the morning rolls out early', score: 18, permalink: '', thumbnailUrl: null },
  { id: 'sample-02', title: 'A paper boat race down the rain gutter after lunch', score: 64, permalink: '', thumbnailUrl: null },
  { id: 'sample-03', title: 'Library cart found a mystery novel under the atlas', score: 7, permalink: '', thumbnailUrl: null },
  { id: 'sample-04', title: 'Night bus riders voted the last seat a window seat', score: 91, permalink: '', thumbnailUrl: null },
  { id: 'sample-05', title: 'Community garden traded tomato starts for basil', score: 33, permalink: '', thumbnailUrl: null },
  { id: 'sample-06', title: 'The lost-and-found shelf now has three identical mugs', score: 12, permalink: '', thumbnailUrl: null },
  { id: 'sample-07', title: 'Park chess table got a handwritten rules card', score: 47, permalink: '', thumbnailUrl: null },
  { id: 'sample-08', title: 'Repair cafe fixed a lamp and a stubborn zipper', score: 25, permalink: '', thumbnailUrl: null },
  { id: 'sample-09', title: 'Choir practice spilled into the hallway again', score: 80, permalink: '', thumbnailUrl: null },
  { id: 'sample-10', title: 'The ferry timetable added a late Sunday run', score: 5, permalink: '', thumbnailUrl: null },
  { id: 'sample-11', title: 'Neighbors painted the stairwell a quiet blue', score: 56, permalink: '', thumbnailUrl: null },
];

export function practicePuzzle(date: string, subreddit: string): Puzzle {
  return {
    date,
    subreddit,
    posts: PRACTICE_POSTS.map((post) => ({ ...post })),
  };
}

export function isPracticePuzzle(puzzle: Puzzle): boolean {
  return puzzle.posts.length === PUZZLE_LENGTH && puzzle.posts.every((post, index) => post.id === PRACTICE_POSTS[index]?.id);
}
