import { deleteCommentAction } from "@/app/actions/groups";
import { ActionForm } from "@/components/action-form";
import { ChangeList } from "@/components/change-list";
import { CommentForm } from "@/components/comment-form";
import type { Category } from "@/lib/categories";
import { listComments, MAX_COMMENT } from "@/lib/comments";
import { momentIST } from "@/lib/dates";
import { getChanges } from "@/lib/history";

// The comments and the changes of one group expense.
export async function ExpenseTalk({ userId, groupId, expenseId, categories }: { userId: string; groupId: string; expenseId: string; categories: Category[] }) {
  const [comments, changes] = await Promise.all([listComments(userId, expenseId), getChanges(userId, groupId, expenseId)]);
  return (
    <>
      <section aria-labelledby="comments-heading" className="glass flex flex-col gap-4 rounded-[30px] p-5">
        <h2 id="comments-heading" className="text-[17px] font-semibold">
          Comments
        </h2>
        {comments.length > 0 && (
          <ul className="flex flex-col gap-4">
            {comments.map((c) => (
              <li key={c.id} className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="note">
                    {c.mine ? "You" : c.name}, {momentIST(c.createdAt)}
                  </p>
                  <p className="break-words">{c.text}</p>
                </div>
                {c.mine && (
                  <ActionForm
                    action={deleteCommentAction.bind(null, expenseId, c.id)}
                    label="Delete"
                    ariaLabel="Delete this comment"
                    confirmMessage="Delete this comment?"
                    className="flex min-h-11 items-center px-2 text-sm font-semibold text-owe"
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        <CommentForm expenseId={expenseId} maxLength={MAX_COMMENT} />
      </section>
      {changes.length > 0 && (
        <section aria-labelledby="changes-heading" className="flex flex-col gap-2">
          <h2 id="changes-heading" className="day">
            Changes
          </h2>
          <ChangeList changes={changes} userId={userId} categories={categories} />
        </section>
      )}
    </>
  );
}
