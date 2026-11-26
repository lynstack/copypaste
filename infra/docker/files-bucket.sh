#!/bin/sh
# Makes the files bucket on SeaweedFS unless it is there, by stack.mts and selfhost.yml alike:
# `files-bucket.sh <master> <bucket>`, run where `weed` is.
set -eu
if ! echo s3.bucket.list | weed shell -master="$1" | awk '{ print $1 }' | grep -qx "$2"; then
  echo "s3.bucket.create -name $2" | weed shell -master="$1"
fi
