interface FamilyConsentProps {
  checked: boolean;
  onChange: (isAgreed: boolean) => void;
}

/** An invited child agrees to join the family of the parent who sent the link. */
const FamilyConsent = ({ checked, onChange }: FamilyConsentProps): React.JSX.Element => (
  <div className="grid gap-3 text-left text-sm">
    <p>
      You are about to be added as a <strong>dependent in another user&apos;s account,</strong> which means that your
      information will become visible to those who have shared this link with you.
    </p>
    <label className="flex cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        name="tc_agreed"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        required
      />
      <span>
        I agree to be added <strong>as a dependent</strong> in another user&apos;s account.
      </span>
    </label>
  </div>
);

export default FamilyConsent;
