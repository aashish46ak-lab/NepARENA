<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Custom registrations reuse the existing external account project and organizer memberships; never provision replacement accounts for the Forms feature.
- Form configuration is validated with shared Zod schemas and database RPCs; capacity and duplicate checks lock the form row to prevent concurrent overbooking.
- Public form metadata loads through a read-only server function; submission attachments use a private Storage bucket and signed links, never public URLs.
