#!/bin/sh
# Builds a small shop repository where the branch agent/footer-copy was committed
# from a three-day-old copy of main. Usage: sh examples/stale-branch.sh <new-directory>
set -eu

repo=${1:?usage: sh examples/stale-branch.sh <new-directory>}
mkdir -p "$repo"
cd "$repo"
git init -q -b main
git config user.name "Demo Shop"
git config user.email "dev@example.com"
git config commit.gpgsign false

commit() {
  git add -A
  GIT_AUTHOR_DATE="$1T10:00:00Z" GIT_COMMITTER_DATE="$1T10:00:00Z" git commit -q -m "$2"
}

mkdir -p src/cart src/pages
echo 'export const shippingFee = 4.9;' > src/cart/shipping.js
echo 'export const total = (items) => items.reduce((sum, item) => sum + item.price, 0);' > src/cart/totals.js
echo '<footer>Demo Shop</footer>' > src/pages/footer.html
commit 2026-11-02 "Shop skeleton"
git tag -f stale-copy >/dev/null

echo 'export const shippingFee = (subtotal) => (subtotal >= 50 ? 0 : 4.9);' > src/cart/shipping.js
echo 'export const total = (items) => items.reduce((sum, item) => sum + item.price * item.quantity, 0);' > src/cart/totals.js
commit 2026-11-03 "Free shipping from 50 EUR, count quantities in the total"

echo 'export const vat = (amount) => Math.round(amount * 20) / 100;' > src/cart/vat.js
echo 'export const total = (items) => Math.round(items.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100) / 100;' > src/cart/totals.js
commit 2026-11-04 "Round totals to the cent, add VAT"

git checkout -q -b agent/footer-copy stale-copy
echo '<footer>Demo Shop, returns accepted for 30 days</footer>' > src/pages/footer.html
git reset -q --soft main
commit 2026-11-05 "Update footer copy"
git checkout -q main
git tag -d stale-copy >/dev/null
